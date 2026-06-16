import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

import { TrainingGraph } from "./TrainingGraph";

const problems = [
  {
    id: "p1",
    title: "Two Sum",
    slug: "two-sum",
    difficulty: "EASY",
    tags: ["Array", "Hash Table"],
    total_submissions: 10,
    accepted_submissions: 5,
    ac_rate: 0.5,
    is_completed: false,
    is_public: true,
    mode: "acm",
    created_at: "2026-05-12T00:00:00",
  },
];

test("renders training graph as a learning path", async () => {
  const user = userEvent.setup();
  render(
    <TrainingGraph
      problems={problems}
      locale="en"
      onPracticeTopic={vi.fn()}
      onOpenProblem={vi.fn()}
    />,
  );
  expect(screen.getByTestId("training-graph")).toBeInTheDocument();
  expect(screen.getAllByText("Arrays & Scans").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: /node details/i })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /node details/i }));
  expect(screen.getByText("Core pattern")).toBeInTheDocument();
});

test("opens visual problem from the selected topic panel", async () => {
  const user = userEvent.setup();
  const openVisual = vi.fn();
  render(
    <TrainingGraph
      problems={problems}
      locale="en"
      onPracticeTopic={vi.fn()}
      onOpenProblem={vi.fn()}
      onOpenVisualProblem={openVisual}
    />,
  );

  await user.click(screen.getByRole("button", { name: /node details/i }));
  await user.click(screen.getByRole("button", { name: /open visual demo/i }));

  expect(openVisual).toHaveBeenCalledWith("p1");
});

test("keeps the topic drawer mounted while closing animation runs", async () => {
  const user = userEvent.setup();
  render(
    <TrainingGraph
      problems={problems}
      locale="en"
      onPracticeTopic={vi.fn()}
      onOpenProblem={vi.fn()}
    />,
  );

  await user.click(screen.getByRole("button", { name: /node details/i }));
  const panel = screen.getByLabelText("Topic details");
  await user.click(screen.getByRole("button", { name: /close topic details/i }));

  expect(panel).toHaveClass("closing");
  await waitFor(() => expect(screen.queryByLabelText("Topic details")).not.toBeInTheDocument());
});
