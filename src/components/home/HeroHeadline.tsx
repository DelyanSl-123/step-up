const LINES = [
  { text: "Танцувай.", cls: "text-white" },
  { text: "Тренирай.", cls: "text-white" },
  { text: "Step Up!", cls: "text-mint-300" },
];

/** Lines slide in one after another (CSS only; skipped for reduced motion). */
export function HeroHeadline() {
  return (
    <h1 id="hero-title" className="mt-8 font-display text-[44px] leading-[1.02] font-extrabold tracking-[-0.03em] sm:text-6xl md:mt-10 md:text-[88px]">
      {LINES.map((l, i) => (
        <span key={l.text} className={`block animate-slide-in ${l.cls}`} style={{ animationDelay: `${150 + i * 120}ms` }}>
          {l.text}
        </span>
      ))}
    </h1>
  );
}
