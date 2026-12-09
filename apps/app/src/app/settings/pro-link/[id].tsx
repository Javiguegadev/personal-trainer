import {
  CONSENT_VERSION,
  type ClientProLink,
  type ProLinkEvent,
  type ProScope,
} from '@pt/contracts';
import { scopesTaken, sortScopes } from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ProfessionalIdentity } from '@/components/ProfessionalIdentity';
import { Screen } from '@/components/Screen';
import { ToggleChips } from '@/components/ToggleChips';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useAcceptProLink, useChangeProLinkScopes, useEndProLink, useProLinks } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * One professional's access (spec 022 AC5–AC7, AC9): a pending request is decided here (the scopes
 * within their professions, what each scope sees and proposes, an explicit consent, "Dar acceso" or
 * "Rechazar"); an active one shows its scopes, the last view and the history, with "Cambiar acceso"
 * and "Quitar acceso". Every change needs a connection (D19).
 */
export default function ProLinkScreen() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const links = useProLinks();
  const [accepted, setAccepted] = useState(false);
  const link = links.data?.links.find((l) => l.id === id);
  const active = links.data?.links.filter((l) => l.status === 'active') ?? [];
  const toList = () =>
    router.canGoBack() ? router.back() : router.replace('/settings/my-professionals');

  return (
    <Screen testID="pro-link-screen">
      <BackLink fallback="/settings/my-professionals" />
      <AppText variant="title" accessibilityRole="header">
        {link?.status === 'pending' ? t.pro.link.titlePending : t.pro.link.title}
      </AppText>
      <OfflineBanner />
      {link ? (
        link.status === 'pending' ? (
          <PendingLink link={link} active={active} onAccepted={() => setAccepted(true)} />
        ) : (
          <ActiveLink link={link} active={active} accepted={accepted} onEnded={toList} />
        )
      ) : links.data ? (
        <View style={styles.gap} testID="pro-link-gone">
          <Notice tone="info" message={t.pro.link.gone} />
          <Button variant="secondary" label={t.pro.link.backToList} onPress={toList} />
        </View>
      ) : links.isError ? (
        <View style={styles.gap} testID="pro-link-load-error">
          <Notice tone="danger" message={t.pro.links.loadError} />
          <Button variant="secondary" label={t.common.retry} onPress={() => void links.refetch()} />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

/** The scopes another active link holds, with that link (AC7): the client ends it first. */
function ScopeTakenNotice({
  link,
  active,
  scopes,
}: {
  link: ClientProLink;
  active: ClientProLink[];
  scopes: ProScope[];
}) {
  const { t, format } = useI18n();
  const router = useRouter();
  const text = useProText();
  const taken = scopesTaken(active, scopes, link.id);
  const holders = active.filter(
    (other) => other.id !== link.id && other.scopes.some((s) => taken.includes(s)),
  );
  if (holders.length === 0) return null;
  return (
    <View style={styles.gap} testID="pro-link-scope-taken">
      {holders.map((other) => (
        <Notice
          key={other.id}
          tone="warning"
          message={format(t.pro.link.scopeTaken, {
            name: other.professional.fullName,
            scopes: text.scopesInline(other.scopes.filter((s) => taken.includes(s))),
          })}
        >
          <Button
            variant="secondary"
            label={format(t.pro.link.openOther, { name: other.professional.fullName })}
            onPress={() =>
              router.push({ pathname: '/settings/pro-link/[id]', params: { id: other.id } })
            }
          />
        </Notice>
      ))}
    </View>
  );
}

/** What each chosen scope sees and proposes, and what is never shared (the Assumptions' lists). */
function ScopeLists({ scopes }: { scopes: ProScope[] }) {
  const { t } = useI18n();
  const k = t.pro.link;
  return (
    <View style={styles.section} testID="pro-link-lists">
      {sortScopes(scopes).map((scope) => (
        <View key={scope} style={styles.gap} testID={`pro-link-list-${scope}`}>
          <AppText variant="label" weight="bold" accessibilityRole="header">
            {t.pro.scopes[scope]}
          </AppText>
          <AppText variant="label">{k.sees}</AppText>
          <AppText>{k.lists[scope].sees}</AppText>
          <AppText variant="label">{k.proposes}</AppText>
          <AppText>{k.lists[scope].proposes}</AppText>
        </View>
      ))}
      <View style={styles.gap} testID="pro-link-never">
        <AppText variant="label" weight="bold">
          {k.never}
        </AppText>
        <AppText>{k.neverList}</AppText>
      </View>
    </View>
  );
}

function PendingLink({
  link,
  active,
  onAccepted,
}: {
  link: ClientProLink;
  active: ClientProLink[];
  onAccepted: () => void;
}) {
  const { t, format } = useI18n();
  const router = useRouter();
  const text = useProText();
  const online = useOnline();
  const now = useNow(60_000);
  const accept = useAcceptProLink();
  const end = useEndProLink();
  const k = t.pro.link;
  const offered = sortScopes(link.professional.professions);
  // One profession: nothing to choose. Two: the client picks, nothing is preselected.
  const [scopes, setScopes] = useState<ProScope[]>(offered.length === 1 ? offered : []);
  const [consent, setConsent] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const taken = scopesTaken(active, scopes, link.id);
  const name = link.professional.fullName;

  const toggle = (scope: ProScope) =>
    setScopes((current) =>
      current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope],
    );

  const submit = () => {
    if (scopes.length === 0) {
      setShowErrors(true);
      return;
    }
    accept.mutate(
      { id: link.id, scopes: sortScopes(scopes), consentVersion: CONSENT_VERSION },
      { onSuccess: onAccepted },
    );
  };

  return (
    <>
      <ProfessionalIdentity professional={link.professional} testID="pro-link-identity" />
      <AppText>{k.asks}</AppText>
      {link.expiresAt ? (
        <AppText variant="caption" tone="muted" testID="pro-link-expires">
          {format(t.pro.links.expires, { when: text.moment(link.expiresAt, now) })}
        </AppText>
      ) : null}
      <ToggleChips
        label={k.chooseScopes}
        options={offered.map((value) => ({ value, label: t.pro.scopes[value] }))}
        selected={scopes}
        onToggle={toggle}
        error={showErrors && scopes.length === 0 ? k.chooseScopesError : null}
        testID="pro-link-scopes"
      />
      {offered.length > 1 ? (
        <AppText variant="caption" tone="muted">
          {k.chooseScopesHint}
        </AppText>
      ) : null}
      <ScopeTakenNotice link={link} active={active} scopes={scopes} />
      {scopes.length > 0 ? <ScopeLists scopes={scopes} /> : null}
      <Checkbox
        label={format(k.consent, { name })}
        checked={consent}
        onChange={setConsent}
        testID="pro-link-consent"
      />
      {accept.isError ? (
        <Notice tone="danger" message={errorMessage(accept.error, t)} testID="pro-link-error" />
      ) : null}
      <Button
        label={k.accept}
        onPress={submit}
        loading={accept.isPending}
        disabled={!online || !consent || taken.length > 0 || end.isPending}
        testID="pro-link-accept"
      />
      {rejecting ? (
        <Notice
          tone="warning"
          message={format(k.rejectConfirm, { name })}
          testID="pro-link-reject-confirm"
        >
          {end.isError ? <AppText tone="danger">{errorMessage(end.error, t)}</AppText> : null}
          <Button
            variant="danger"
            label={k.rejectYes}
            onPress={() =>
              end.mutate(link.id, {
                onSuccess: () =>
                  router.canGoBack() ? router.back() : router.replace('/settings/my-professionals'),
              })
            }
            loading={end.isPending}
            disabled={!online || accept.isPending}
            testID="pro-link-reject-yes"
          />
          <Button variant="ghost" label={k.cancel} onPress={() => setRejecting(false)} />
        </Notice>
      ) : (
        <Button
          variant="ghost"
          label={k.reject}
          onPress={() => setRejecting(true)}
          testID="pro-link-reject"
        />
      )}
      {!online ? (
        <AppText variant="caption" tone="muted" testID="pro-link-offline">
          {t.pro.links.offline}
        </AppText>
      ) : null}
    </>
  );
}

function ActiveLink({
  link,
  active,
  accepted,
  onEnded,
}: {
  link: ClientProLink;
  active: ClientProLink[];
  accepted: boolean;
  onEnded: () => void;
}) {
  const { t, format } = useI18n();
  const text = useProText();
  const online = useOnline();
  const now = useNow(60_000);
  const change = useChangeProLinkScopes();
  const end = useEndProLink();
  const k = t.pro.link;
  const name = link.professional.fullName;
  const [editing, setEditing] = useState(false);
  const [scopes, setScopes] = useState<ProScope[]>(link.scopes);
  const [removing, setRemoving] = useState(false);
  const offered = sortScopes(link.professional.professions);
  const taken = scopesTaken(active, scopes, link.id);
  const unchanged =
    sortScopes(scopes).join() === sortScopes(link.scopes).join() || scopes.length === 0;

  const toggle = (scope: ProScope) =>
    setScopes((current) =>
      current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope],
    );

  return (
    <>
      {accepted ? (
        <Notice
          tone="success"
          message={format(k.accepted, { name, scopes: text.scopesInline(link.scopes) })}
          testID="pro-link-accepted"
        />
      ) : null}
      {change.isSuccess && !editing ? (
        <Notice tone="success" message={k.saved} testID="pro-link-saved" />
      ) : null}
      <ProfessionalIdentity professional={link.professional} testID="pro-link-identity" />
      <AppText testID="pro-link-scopes-line">
        {format(t.pro.links.scopes, { scopes: text.scopesInline(link.scopes) })}
      </AppText>
      <AppText tone="muted" testID="pro-link-viewed">
        {link.lastViewedAt
          ? format(t.pro.links.viewedAt, { when: text.moment(link.lastViewedAt, now) })
          : t.pro.links.notViewed}
      </AppText>
      {editing ? (
        <View style={styles.section} testID="pro-link-change">
          <ToggleChips
            label={k.chooseScopes}
            options={offered.map((value) => ({ value, label: t.pro.scopes[value] }))}
            selected={scopes}
            onToggle={toggle}
            error={scopes.length === 0 ? k.chooseScopesError : null}
            testID="pro-link-change-scopes"
          />
          <ScopeTakenNotice link={link} active={active} scopes={scopes} />
          {scopes.length > 0 ? <ScopeLists scopes={scopes} /> : null}
          {change.isError ? <Notice tone="danger" message={errorMessage(change.error, t)} /> : null}
          <Button
            label={k.save}
            onPress={() =>
              change.mutate(
                { id: link.id, scopes: sortScopes(scopes) },
                { onSuccess: () => setEditing(false) },
              )
            }
            loading={change.isPending}
            disabled={!online || unchanged || taken.length > 0}
            testID="pro-link-change-save"
          />
          <Button
            variant="ghost"
            label={k.cancel}
            onPress={() => {
              setScopes(link.scopes);
              setEditing(false);
              change.reset();
            }}
          />
        </View>
      ) : offered.length > 1 ? (
        // One profession leaves nothing to change: "Quitar acceso" is the way out.
        <Button
          variant="secondary"
          label={k.change}
          onPress={() => {
            setScopes(link.scopes);
            change.reset();
            setEditing(true);
          }}
          disabled={!online}
          testID="pro-link-change-open"
        />
      ) : null}
      {removing ? (
        <Notice
          tone="danger"
          message={format(k.removeConfirm, { name })}
          testID="pro-link-remove-confirm"
        >
          {end.isError ? <AppText tone="danger">{errorMessage(end.error, t)}</AppText> : null}
          <Button
            variant="danger"
            label={format(k.removeYes, { name })}
            onPress={() => end.mutate(link.id, { onSuccess: onEnded })}
            loading={end.isPending}
            disabled={!online}
            testID="pro-link-remove-yes"
          />
          <Button variant="ghost" label={k.cancel} onPress={() => setRemoving(false)} />
        </Notice>
      ) : (
        <Button
          variant="danger"
          label={k.remove}
          onPress={() => setRemoving(true)}
          disabled={!online}
          testID="pro-link-remove"
        />
      )}
      {!online ? (
        <AppText variant="caption" tone="muted" testID="pro-link-offline">
          {t.pro.links.offline}
        </AppText>
      ) : null}
      <LinkHistory history={link.history} now={now} />
    </>
  );
}

/** The history of the link, newest first (AC9). */
function LinkHistory({ history, now }: { history: ProLinkEvent[]; now: Date }) {
  const { t, format } = useI18n();
  const text = useProText();
  const k = t.pro.link;
  const line = (event: ProLinkEvent) => {
    switch (event.kind) {
      case 'accepted':
      case 'scope_changed':
        return format(k.events[event.kind], { scopes: text.scopesInline(event.scopes ?? []) });
      case 'ended':
        return event.endedBy ? k.endedBy[event.endedBy] : k.events.ended;
      default:
        return k.events[event.kind];
    }
  };
  return (
    <View style={styles.section} testID="pro-link-history">
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {k.history}
      </AppText>
      {[...history].reverse().map((event, index) => (
        <View key={`${event.at}-${index}`} style={styles.event}>
          <AppText>{line(event)}</AppText>
          <AppText variant="caption" tone="muted">
            {text.moment(event.at, now)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  section: { gap: tokens.space.md },
  event: { gap: 2 },
});
