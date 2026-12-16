import type { ProClientNutrition, ProClientTraining, ProProposal } from '@pt/contracts';
import { formatNumber, planProposalDays } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useProProposals, useWithdrawProposal } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';

/**
 * "Propuestas" on a client's screen (spec 022 AC11–AC13, AC18): what the professional can propose
 * within the scopes, how many wait (5 at most), and every proposal sent with its status, the client's
 * reason for a rejection and "Retirar" for a pending one. Sending and withdrawing need a connection.
 */
export function ProClientProposals({
  clientId,
  label,
  nutrition,
  training,
}: {
  clientId: string;
  label: string;
  /** The nutrition scope, or null without it: targets are proposed only with it. */
  nutrition: ProClientNutrition | null;
  /** The training scope, or null without it: a routine is proposed only with it. */
  training: ProClientTraining | null;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const proposals = useProProposals(clientId);
  const k = t.pro.sent;
  const list = proposals.data?.proposals ?? [];
  const pendingMax = proposals.data?.pendingMax ?? 0;
  const pending = list.filter((p) => p.status === 'pending').length;
  const full = proposals.data !== undefined && pending >= pendingMax;

  return (
    <Card title={k.title} testID="pro-proposals">
      <AppText tone="muted">{k.intro}</AppText>
      {proposals.data ? (
        <AppText variant="caption" tone="muted" testID="pro-proposals-count">
          {format(k.count, { count: String(pending), max: String(pendingMax) })}
        </AppText>
      ) : null}
      {full ? (
        <Notice
          tone="info"
          message={format(k.limit, { max: String(pendingMax) })}
          testID="pro-proposals-full"
        />
      ) : null}
      <Button
        variant="secondary"
        label={k.proposePlan}
        onPress={() =>
          router.push({ pathname: '/pro/client/[clientId]/propose/plan', params: { clientId } })
        }
        disabled={!online || full || proposals.data === undefined}
        testID="pro-propose-plan"
      />
      {training ? (
        <Button
          variant="secondary"
          label={training.program ? k.proposeRoutineChange : k.proposeRoutineNew}
          onPress={() =>
            router.push({
              pathname: '/pro/client/[clientId]/propose/routine',
              params: { clientId },
            })
          }
          disabled={!online || full || proposals.data === undefined}
          testID="pro-propose-routine"
        />
      ) : null}
      {nutrition ? (
        nutrition.targetLimits ? (
          <Button
            variant="secondary"
            label={k.proposeTargets}
            onPress={() =>
              router.push({
                pathname: '/pro/client/[clientId]/propose/targets',
                params: { clientId },
              })
            }
            disabled={!online || full || proposals.data === undefined}
            testID="pro-propose-targets"
          />
        ) : (
          <AppText variant="caption" tone="muted" testID="pro-targets-not-allowed">
            {k.targetsNotAllowed}
          </AppText>
        )
      ) : null}
      {!online ? (
        <AppText variant="caption" tone="muted">
          {k.offline}
        </AppText>
      ) : null}
      {proposals.data ? (
        list.length === 0 ? (
          <AppText tone="muted" testID="pro-proposals-empty">
            {k.empty}
          </AppText>
        ) : (
          <View style={styles.list}>
            {list.map((proposal) => (
              <SentProposal
                key={proposal.id}
                clientId={clientId}
                label={label}
                proposal={proposal}
              />
            ))}
          </View>
        )
      ) : proposals.isError ? (
        <View style={styles.gap} testID="pro-proposals-error">
          <Notice tone="danger" message={k.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void proposals.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Card>
  );
}

/** One proposal sent: what it is, when, its status and, while pending, "Retirar" with a confirmation. */
function SentProposal({
  clientId,
  label,
  proposal,
}: {
  clientId: string;
  label: string;
  proposal: ProProposal;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const text = useProText();
  const now = useNow(60_000);
  const online = useOnline();
  const withdraw = useWithdrawProposal();
  const [confirming, setConfirming] = useState(false);
  const k = t.pro.sent;
  const { content, status } = proposal;
  const n = (value: number) => formatNumber(value, locale);

  const what = (() => {
    switch (content.kind) {
      case 'plan': {
        const count = planProposalDays(content).length;
        return count === 1 ? k.what.planOne : format(k.what.planOther, { count: String(count) });
      }
      case 'routine':
        return content.base ? k.what.routineChange : k.what.routineNew;
      case 'targets':
        return format(k.what.targets, {
          kcal: n(content.targets.kcal),
          protein: n(content.targets.proteinG),
          carbs: n(content.targets.carbsG),
          fat: n(content.targets.fatG),
        });
    }
  })();
  const when = (iso: string | null) => (iso ? text.moment(iso, now) : '');
  const statusLine =
    status === 'pending'
      ? proposal.expiresAt
        ? format(k.status.pendingExpires, { when: when(proposal.expiresAt) })
        : k.status.pending
      : status === 'expired'
        ? k.status.expired
        : format(k.status[status], { when: when(proposal.decidedAt) }).trim();

  return (
    <View
      style={[styles.item, { borderTopColor: colors.border }]}
      testID={`pro-proposal-${proposal.id}`}
    >
      <AppText weight="semibold">{what}</AppText>
      <AppText variant="caption" tone="muted">
        {format(k.sentAt, { when: when(proposal.sentAt) })}
      </AppText>
      <AppText
        weight="bold"
        tone={status === 'pending' ? undefined : 'muted'}
        testID={`pro-proposal-${proposal.id}-status`}
      >
        {statusLine}
      </AppText>
      {status === 'rejected' && proposal.reason ? (
        <AppText testID={`pro-proposal-${proposal.id}-reason`}>
          {format(k.reason, { reason: proposal.reason })}
        </AppText>
      ) : null}
      {proposal.note ? (
        <AppText variant="caption" tone="muted" numberOfLines={3}>
          {format(k.note, { note: proposal.note })}
        </AppText>
      ) : null}
      {status !== 'pending' ? null : confirming ? (
        <Notice
          tone="warning"
          message={format(k.withdrawConfirm, { label })}
          testID="pro-proposal-withdraw-confirm"
        >
          {withdraw.isError ? (
            <AppText tone="danger">{errorMessage(withdraw.error, t)}</AppText>
          ) : null}
          <Button
            variant="danger"
            label={k.withdrawYes}
            onPress={() => withdraw.mutate({ clientId, id: proposal.id })}
            loading={withdraw.isPending}
            disabled={!online}
            testID="pro-proposal-withdraw-yes"
          />
          <Button variant="ghost" label={k.cancel} onPress={() => setConfirming(false)} />
        </Notice>
      ) : (
        <View style={styles.action}>
          <Button
            variant="ghost"
            label={k.withdraw}
            onPress={() => setConfirming(true)}
            disabled={!online}
            testID={`pro-proposal-${proposal.id}-withdraw`}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  list: { gap: tokens.space.sm },
  item: {
    gap: tokens.space.xs,
    paddingTop: tokens.space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  action: { alignSelf: 'flex-start' },
});
