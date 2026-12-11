const WORDS = ["Хип-хоп", "Зумба", "Йога", "Пилатес", "Латино", "K-pop", "Стречинг", "Детски танци", "Фитнес"];

export function Marquee({ tilt = true }: { tilt?: boolean }) {
  const row = [...WORDS, ...WORDS];
  return (
    <div className={`relative z-10 -mx-4 overflow-hidden bg-mint-500 py-3 md:py-4 ${tilt ? "-rotate-2" : ""}`} aria-label="Стилове в студиото">
      <ul className="flex w-max animate-marquee gap-6 whitespace-nowrap font-display text-lg font-bold text-plum-900 uppercase md:text-2xl">
        {row.map((w, i) => (
          <li key={i} className="flex items-center gap-6" aria-hidden={i >= WORDS.length}>
            {w}
            <span aria-hidden="true">✦</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
