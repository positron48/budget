"use client";

import CategoryIcon from "@/components/CategoryIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { donutLayout } from "@/lib/donut-layout";
import Link from "next/link";
import { chartPalettes } from "@/lib/theme/colors";

export type DonutDatum = {
  label: string;
  value: number;
  color?: string;
  href?: string;
};

interface DonutChartProps {
  data: DonutDatum[];
  size?: number;
  strokeWidth?: number;
  centerLabel?: string;
  centerSubLabel?: string;
  className?: string;
  valueFormatter?: (value: number) => string;
}

export default function DonutChart({
  data,
  size = 260,
  strokeWidth,
  centerLabel,
  centerSubLabel,
  className = "",
  valueFormatter = String,
}: DonutChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(540);
  const [hover, setHover] = useState<number>();
  const [selected, setSelected] = useState<number>();
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { parts, radius, height, dot, compact } = useMemo(() => {
    const items = data.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
    const layout = donutLayout(
      items.map((item) => item.value),
      width,
      size,
    );
    const parts = layout.parts.map((p) => {
      const item = items[p.index];
      const percent = (item.value / layout.total) * 100;
      return {
        ...p,
        ...item,
        color: item.color || chartPalettes.mixed[p.index % chartPalettes.mixed.length],
        percent: percent < 1 ? "<1%" : Math.round(percent) + "%",
      };
    });
    return { ...layout, parts };
  }, [data, size, width]);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const stroke = strokeWidth ?? radius * 0.24;
  const r = radius - stroke / 2;
  const cx = width / 2,
    cy = height / 2;
  const active = parts[hover ?? selected ?? -1];
  const value = active ? valueFormatter(active.value) : (centerSubLabel ?? valueFormatter(total));
  const inner = 2 * (radius - stroke) - 6;
  return (
    <div className={`donut ${className}`} ref={box} style={{ height }}>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {parts.map((p) => {
          const x = cx + p.side * dot;
          const gap = parts.length === 1 ? 0 : Math.min(0.022, p.angle * 0.15);
          const arc = (
            <>
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={p.color}
                strokeWidth={stroke + (active === p ? 4 : 0)}
                strokeDasharray={`${r * (p.angle - gap)} ${r * (2 * Math.PI - p.angle + gap)}`}
                transform={`rotate(${((p.start + gap / 2) * 180) / Math.PI} ${cx} ${cy})`}
              />
              <polyline
                points={p.points.map((pair) => pair.join(",")).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeOpacity={active === p ? 1 : 0.48}
                strokeLinejoin="round"
              />
              <circle cx={x} cy={p.y} r={2.6} fill={p.color} />
            </>
          );
          return (
            <g
              key={p.index}
              opacity={!active || active === p ? 1 : 0.32}
              onMouseEnter={() => setHover(p.index)}
              onMouseLeave={() => setHover(undefined)}
            >
              <title>
                {p.label} · {valueFormatter(p.value)} · {p.percent}
              </title>
              {p.href ? (
                <a href={p.href} tabIndex={-1}>
                  {arc}
                </a>
              ) : (
                <g onClick={() => setSelected(selected === p.index ? undefined : p.index)}>{arc}</g>
              )}
            </g>
          );
        })}
      </svg>
      {parts.map((p) => {
        const label = `${p.label} · ${p.percent} · ${valueFormatter(p.value)}`;
        const props = {
          className: p.side > 0 ? "donut-label" : "donut-label left-label",
          title: label,
          "aria-label": label,
          style: {
            top: p.y,
            [p.side > 0 ? "left" : "right"]: ((cx + dot + 7) / width) * 100 + "%",
            width: (Math.max(0, cx - dot - 7) / width) * 100 + "%",
            opacity: !active || active === p ? 1 : 0.45,
          },
          onMouseEnter: () => setHover(p.index),
          onMouseLeave: () => setHover(undefined),
          onFocus: () => setHover(p.index),
          onBlur: () => setHover(undefined),
        };
        const content = (
          <>
            <span>
              <CategoryIcon name={p.label} size={15} />
              <b>{p.label}</b>
            </span>
            <small>
              {compact ? "" : " · "}
              {p.percent}
            </small>
          </>
        );
        return p.href ? (
          <Link {...props} key={p.index} href={p.href}>
            {content}
          </Link>
        ) : (
          <button
            {...props}
            type="button"
            key={p.index}
            aria-pressed={selected === p.index}
            onClick={() => setSelected(selected === p.index ? undefined : p.index)}
          >
            {content}
          </button>
        );
      })}
      <div className="donut-center" style={{ width: inner }}>
        {inner > 74 && <span className="truncate">{active?.label ?? centerLabel}</span>}
        {inner >= value.length * 5.3 && (
          <strong className="money" style={{ fontSize: Math.min(19, inner / (value.length * 0.57)) }}>
            {value}
          </strong>
        )}
      </div>
      {active && (
        <div role="tooltip" className="donut-tooltip">
          {active.label} · {valueFormatter(active.value)} · {active.percent}
        </div>
      )}
    </div>
  );
}
