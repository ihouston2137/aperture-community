/** The planner's badge, from the original build-season page. */
export function PlannerLogo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="planner-logo-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe07a" />
          <stop offset="1" stopColor="#f0a800" />
        </linearGradient>
      </defs>
      <polygon points="32,2 58,17 58,47 32,62 6,47 6,17" fill="#0b1a45" stroke="url(#planner-logo-gold)" strokeWidth="2.5" />
      <path d="M16 46 V20 L25 28 H39 L48 20 V46 Q32 56 16 46 Z" fill="#14307a" stroke="url(#planner-logo-gold)" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M22 37 l6 -3 M42 37 l-6 -3" stroke="#ffc72c" strokeWidth="3" strokeLinecap="round" />
      <circle cx="25" cy="37" r="1.6" fill="#38d6ff" />
      <circle cx="39" cy="37" r="1.6" fill="#38d6ff" />
      <path d="M29 43 L32 45 L35 43" stroke="#ffe07a" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M14 42 H6 M14 45 H8 M50 42 H58 M50 45 H56" stroke="#38d6ff" strokeWidth="1.4" strokeLinecap="round" opacity=".85" />
    </svg>
  );
}
