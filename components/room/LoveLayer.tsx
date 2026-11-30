'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { useMemo } from 'react';
import { useRoom, type LoveEvent } from './RoomProvider';

const BIG: Record<string, { emoji: string; text: (n: string) => string }> = {
  hug: { emoji: '🫂', text: (n) => (n === 'You' ? 'Hug sent' : `${n} is hugging you`) },
  kiss: { emoji: '😘', text: (n) => (n === 'You' ? 'Kiss sent' : `${n} sent you a kiss`) },
  heart: { emoji: '💖', text: (n) => (n === 'You' ? 'Love sent' : `${n} sent you love`) },
  miss: { emoji: '🥺', text: (n) => (n === 'You' ? 'They know you miss them' : `${n} misses you`) },
  arrive: { emoji: '💞', text: (n) => `${n} is here` },
};

function Burst({ e }: { e: LoveEvent }) {
  const pieces = useMemo(
    () => Array.from({ length: e.kind === 'react' ? 8 : 16 }, (_, i) => ({
      x: 5 + Math.random() * 90, d: Math.random() * 0.5 + i * 0.04, s: 0.8 + Math.random() * 0.9, r: (Math.random() - 0.5) * 60,
      emoji: e.kind === 'react' ? e.emoji : ['❤️', '💖', '💕', '💗', '✨'][i % 5],
    })),
    [e],
  );
  return (
    <>
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          initial={{ y: 0, opacity: 0, scale: 0.4 }}
          animate={{ y: '-75vh', opacity: [0, 1, 1, 0], scale: p.s, rotate: p.r }}
          transition={{ duration: 3.2, delay: p.d, ease: 'easeOut' }}
          className="absolute bottom-0 text-4xl"
          style={{ left: `${p.x}%` }}
        >
          {p.emoji}
        </motion.span>
      ))}
    </>
  );
}

/** Floating hearts, reactions, hugs and kisses for both of you. */
export function LoveLayer() {
  const { love } = useRoom();
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      <AnimatePresence>
        {love.map((e) => (
          <motion.div key={e.id} className="absolute inset-0" exit={{ opacity: 0 }}>
            <Burst e={e} />
            {BIG[e.kind] && (
              <motion.div
                initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: [0, 1, 1, 0], scale: [0.5, 1.15, 1, 1.05] }}
                transition={{ duration: 3, times: [0, 0.2, 0.8, 1] }}
                className="absolute inset-0 grid place-items-center"
              >
                <div className="text-center">
                  <div className="text-[110px] drop-shadow-[0_0_40px_rgba(255,79,139,.7)]">{BIG[e.kind].emoji}</div>
                  <div className="glass-strong mt-2 inline-block rounded-full px-5 py-2 text-lg font-medium">{BIG[e.kind].text(e.from || 'Your love')}</div>
                </div>
              </motion.div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
