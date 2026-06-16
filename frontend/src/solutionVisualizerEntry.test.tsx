import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import { OfficialSolution } from "./main";

test("renders the visualization entry at the bottom of the solution", async () => {
  const user = userEvent.setup();
  const openVisualizer = vi.fn();

  render(
    <OfficialSolution
      solution={{ explanation: "Use two pointers after sorting.", code: "", language: "python" }}
      locale="zh"
      onOpenVisualizer={openVisualizer}
    />,
  );

  expect(screen.getByText("Use two pointers after sorting.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "打开可视化" }));

  expect(openVisualizer).toHaveBeenCalledOnce();
});
