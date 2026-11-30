'use client';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-base' : 'text-xl';
  return (
    <Link href="/" className={`inline-flex items-center gap-2 font-semibold tracking-[0.18em] ${cls}`}>
      TOGETHER <span className="animate-heartbeat inline-block text-rose">❤</span>
    </Link>
  );
}

export function Button({
  variant = 'love', className = '', loading, children, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'love' | 'glass' | 'ghost'; loading?: boolean }) {
  const base = 'relative inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition-all active:scale-[.97] disabled:opacity-50 disabled:pointer-events-none';
  const v = variant === 'love'
    ? 'btn-love text-white hover:brightness-110'
    : variant === 'glass' ? 'glass text-moon hover:bg-white/10' : 'text-haze hover:text-moon hover:bg-white/5';
  return (
    <button className={`${base} ${v} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading ? <Spinner /> : children}
    </button>
  );
}

export function IconButton({
  active, danger, className = '', children, label, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; danger?: boolean; label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg transition-all active:scale-95 ${
        danger ? 'bg-rose text-white hover:brightness-110' : active ? 'bg-white text-ink' : 'glass hover:bg-white/15'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Field({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-haze">{label}</span>}
      <input
        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-moon placeholder:text-haze/60 outline-none transition focus:border-blush/60 focus:bg-white/[.08]"
        {...rest}
      />
    </label>
  );
}

export function Avatar({ user, size = 40, online }: { user?: { name: string; avatar: string | null } | null; size?: number; online?: boolean }) {
  const initials = (user?.name || '?').trim().slice(0, 1).toUpperCase();
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {user?.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.avatar} alt={user.name} className="h-full w-full rounded-full object-cover ring-2 ring-white/10" />
      ) : (
        <span
          className="grid h-full w-full place-items-center rounded-full bg-gradient-to-br from-rose to-violet font-semibold text-white ring-2 ring-white/10"
          style={{ fontSize: size * 0.42 }}
        >
          {initials}
        </span>
      )}
      {online !== undefined && (
        <span
          className={`absolute bottom-0 right-0 rounded-full ring-2 ring-ink ${online ? 'bg-emerald-400' : 'bg-zinc-500'}`}
          style={{ width: size * 0.28, height: size * 0.28 }}
        />
      )}
    </span>
  );
}

export function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />;
}

/** Full-screen loading state: a softly beating heart. */
export function HeartLoader({ text = 'Getting things cozy…' }: { text?: string }) {
  return (
    <div className="fixed inset-0 grid place-items-center">
      <div className="flex flex-col items-center gap-5">
        <motion.div
          animate={{ scale: [1, 1.2, 1, 1.12, 1] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
          className="text-6xl drop-shadow-[0_0_30px_rgba(255,79,139,.6)]"
        >
          ❤️
        </motion.div>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="text-sm text-haze">
          {text}
        </motion.p>
      </div>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass rounded-3xl p-5 ${className}`}>{children}</div>;
}

/** Animated night sky with twinkling stars and the couple's theme gradient. */
export function NightSky() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    let stars: { x: number; y: number; r: number; s: number; p: number }[] = [];
    let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
    const resize = () => {
      c.width = innerWidth * devicePixelRatio;
      c.height = innerHeight * devicePixelRatio;
      const n = Math.min(260, Math.floor((innerWidth * innerHeight) / 5200));
      stars = Array.from({ length: n }, () => ({
        x: Math.random() * c.width, y: Math.random() * c.height,
        r: (Math.random() * 1.2 + 0.2) * devicePixelRatio, s: Math.random() * 0.002 + 0.0006, p: Math.random() * Math.PI * 2,
      }));
    };
    resize();
    addEventListener('resize', resize);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = (t: number) => {
      ctx.clearRect(0, 0, c.width, c.height);
      for (const s of stars) {
        const a = reduce ? 0.7 : 0.35 + 0.65 * Math.abs(Math.sin(t * s.s + s.p));
        ctx.fillStyle = `rgba(255,255,255,${a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduce) {
        if (!shooting && Math.random() < 0.002) {
          shooting = { x: Math.random() * c.width * 0.7, y: Math.random() * c.height * 0.3, vx: 9 * devicePixelRatio, vy: 4 * devicePixelRatio, life: 1 };
        }
        if (shooting) {
          const g = ctx.createLinearGradient(shooting.x, shooting.y, shooting.x - shooting.vx * 12, shooting.y - shooting.vy * 12);
          g.addColorStop(0, `rgba(255,220,240,${shooting.life})`);
          g.addColorStop(1, 'rgba(255,220,240,0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.6 * devicePixelRatio;
          ctx.beginPath();
          ctx.moveTo(shooting.x, shooting.y);
          ctx.lineTo(shooting.x - shooting.vx * 12, shooting.y - shooting.vy * 12);
          ctx.stroke();
          shooting.x += shooting.vx;
          shooting.y += shooting.vy;
          shooting.life -= 0.012;
          if (shooting.life <= 0) shooting = null;
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); };
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div
        className="absolute inset-0 transition-[background] duration-1000"
        style={{
          background:
            'radial-gradient(1100px 700px at 85% -10%, var(--theme-a), transparent 60%), radial-gradient(900px 600px at -10% 100%, var(--theme-b), transparent 60%), radial-gradient(700px 500px at 50% 120%, var(--theme-c), transparent 65%), #07060d',
        }}
      />
      <canvas ref={ref} className="absolute inset-0 h-full w-full opacity-80" />
    </div>
  );
}
