import type { ReactNode } from "react";

export type SpineStep = {
  step: number;
  tone: "primary" | "neutral";
  title: string;
  description: string;
};

export function SpineDotRail({
  tone,
  colClassName,
  dotClassName,
}: {
  tone: string;
  colClassName: string;
  dotClassName: string;
}) {
  return (
    <div className={`swiss-spine-col ${colClassName}`} aria-hidden="true">
      <span className={`swiss-spine-dot ${dotClassName}`} data-spine={tone} />
    </div>
  );
}

export function SpineGapRail({
  colClassName,
  dotClassName,
  gapKind,
  tone,
}: {
  colClassName: string;
  dotClassName: string;
  gapKind?: string;
  tone?: string;
}) {
  return (
    <div
      className={`swiss-spine-col swiss-spine-gap-col ${colClassName}`}
      aria-hidden="true"
    >
      <span className={dotClassName} data-gap-kind={gapKind} data-tone={tone} />
    </div>
  );
}

export function SpineList({ children }: { children: ReactNode }) {
  return <ol className="spine">{children}</ol>;
}

export function SpineStepRow({ step, tone, title, description }: SpineStep) {
  return (
    <li className="spine-item spine-step-item">
      <div className="spine-step-row">
        <span className="spine-rail" aria-hidden="true">
          <span className="spine-step-node" data-tone={tone}>
            {step}
          </span>
        </span>
        <div className="spine-step-copy">
          <strong>{title}</strong>
          <p>{description}</p>
        </div>
      </div>
    </li>
  );
}
