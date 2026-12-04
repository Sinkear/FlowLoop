import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("brand-mark", className)} aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <rect
          x="0.6"
          y="0.6"
          width="30.8"
          height="30.8"
          rx="9.4"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="1.2"
        />
        <ellipse
          cx="16"
          cy="16.6"
          rx="11.1"
          ry="7.1"
          transform="rotate(-24 16 16.6)"
          stroke="rgba(255,255,255,0.3)"
          strokeWidth="1.1"
        />
        <circle cx="26.2" cy="10.7" r="1.7" fill="#99f6e4" />
        <path
          d="M8.2 10.2 11.1 20.2c.6 1.9 1.8 2 2.5.2l2.4-6.2 2.4 6.2c.7 1.8 1.9 1.7 2.5-.2l2.9-10"
          stroke="white"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function BrandWordmark({
  className,
  display = false,
}: {
  className?: string;
  display?: boolean;
}) {
  return (
    <span className={cn("brand-wordmark", display && "brand-wordmark--display", className)}>
      <span className="brand-wordmark__work">Work</span>
      <span className="brand-wordmark__loop">Loop</span>
    </span>
  );
}

export function BrandLockup({
  className,
  markClassName,
  wordmarkClassName,
}: {
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <BrandMark className={markClassName} />
      <BrandWordmark className={wordmarkClassName} />
    </span>
  );
}
