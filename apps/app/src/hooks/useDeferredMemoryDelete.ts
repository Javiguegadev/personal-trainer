import type { Memory } from '@pt/contracts';
import { useEffect, useRef, useState } from 'react';
import { useMemoryActions } from '@/lib/api';
import { ABOUT_ME_UNDO_MS } from './useDeferredClear';

/**
 * "Borrar" of a memory with the 5-second undo of spec 014 (spec 032 AC9): it is sent when the seconds
 * end or the screen closes. The memory shows as deleted meanwhile, and again if the delete fails.
 */
export function useDeferredMemoryDelete() {
  const { remove } = useMemoryActions();
  const [pending, setPending] = useState<Memory | null>(null);
  // Read by the timer and by the unmount, which must see the latest values without re-running.
  const waiting = useRef<string | null>(null);
  const send = useRef(remove.mutate);
  useEffect(() => {
    send.current = remove.mutate;
  });

  const flush = () => {
    const id = waiting.current;
    waiting.current = null;
    if (id !== null) send.current(id);
  };

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      flush();
      setPending(null);
    }, ABOUT_ME_UNDO_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  useEffect(() => flush, []);

  return {
    pending,
    /** Hidden from the list: the undo is open, or the delete is on its way. */
    isDeleted: (id: string) => pending?.id === id || (remove.isPending && remove.variables === id),
    error: remove.error,
    request(memory: Memory) {
      flush();
      remove.reset();
      waiting.current = memory.id;
      setPending(memory);
    },
    undo() {
      waiting.current = null;
      setPending(null);
    },
  };
}
