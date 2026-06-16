import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { AlgorithmVisualizer } from "./AlgorithmVisualizer";
import type { ProblemDetail } from "../lib/schemas";

const sortColorsProblem: ProblemDetail = {
  id: "p-sort",
  title: "Sort Colors",
  slug: "sort-colors",
  description: "Sort 0, 1, and 2 in-place.",
  difficulty: "MEDIUM",
  tags: ["Array", "Two Pointers", "Sorting"],
  time_limit: 1000,
  memory_limit: 256,
  hint: "Use three regions.",
  mode: "both",
  input_format: null,
  output_format: null,
  function_signature: null,
  total_submissions: 0,
  accepted_submissions: 0,
  ac_rate: 0,
  sample_testcases: [],
  created_at: "2026-06-16T00:00:00",
};

test("renders an interactive visualization and advances steps", async () => {
  const user = userEvent.setup();
  render(<AlgorithmVisualizer problem={sortColorsProblem} locale="en" />);

  expect(screen.getByText("Sort Colors: Three-way Partition")).toBeInTheDocument();
  expect(screen.getByText("mid=0 sees 2")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("mid=0 sees 0")).toBeInTheDocument();
});
