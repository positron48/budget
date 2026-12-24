import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AmountVisibility } from "@/components/AmountVisibility";
import PortfolioLineChart from "@/components/PortfolioLineChart";

vi.mock("next-intl", () => ({ useLocale: () => "en" }));

function chart(values: number[], unit?: string) {
  const points = values.map((value, i) => ({ date: `2026-01-0${i + 1}`, value }));
  return render(
    <AmountVisibility initialHidden>
      <PortfolioLineChart title="Profit" from={points[0].date} to={points[1].date} locale="en"
        currency={unit ? undefined : "USD"} unit={unit}
        series={[{ key: "profit", title: "Profit", color: "blue", points }]} />
    </AmountVisibility>,
  );
}

it("uses the absolute peak for signed chart labels, SVG titles and keyboard tooltips", () => {
  const { container } = chart([-2468, 1234]);
  expect(container.querySelector("polyline title")).toHaveTextContent("-100%");
  fireEvent.keyDown(screen.getByRole("img"), { key: "End" });
  expect(screen.getByRole("status")).toHaveTextContent("Profit: 50%");
  expect(container).not.toHaveTextContent(/\$|1,234|2,468/);
});

it("preserves percentage series without scaling them again", () => {
  const { container } = chart([5, 10], "%");
  expect(container.querySelector("polyline title")).toHaveTextContent("10 %");
  expect(container).not.toHaveTextContent("100%");
});

it("does not divide by zero for a flat empty balance", () => {
  const { container } = chart([0, 0]);
  expect(container.querySelector("polyline title")).toHaveTextContent("••••");
  expect(container).not.toHaveTextContent(/NaN|∞|\$/);
});
