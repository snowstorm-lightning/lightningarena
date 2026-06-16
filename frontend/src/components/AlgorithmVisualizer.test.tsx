import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { AlgorithmVisualizer } from "./AlgorithmVisualizer";
import { getAlgorithmVisualization } from "../lib/algorithmVisualizations";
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

test("chooses reusable templates for problems without dedicated demos", () => {
  const cases = [
    {
      slug: "single-number",
      title: "Single Number",
      tags: ["Array", "Bit Manipulation"],
      template: "Bitwise State Compression",
    },
    {
      slug: "kth-largest-element-in-an-array",
      title: "Kth Largest Element in an Array",
      tags: ["Array", "Heap"],
      template: "Priority-queue Candidates",
    },
    {
      slug: "maximum-depth-of-binary-tree",
      title: "Maximum Depth of Binary Tree",
      tags: ["Tree", "Depth-First Search"],
      template: "Tree Traversal Return Value",
    },
    {
      slug: "lru-cache",
      title: "LRU Cache",
      tags: ["Design", "Hash Table", "Linked List"],
      template: "Data-structure Coordination",
    },
    {
      slug: "threshold-connectivity-review",
      title: "Threshold Connectivity Review",
      tags: ["Graph", "Offline", "DSU"],
      template: "Graph or Grid Search",
    },
  ];

  for (const item of cases) {
    const demo = getAlgorithmVisualization({ slug: item.slug, title: item.title, tags: item.tags });
    expect(demo?.templateName?.en).toBe(item.template);
    expect(demo?.steps.length).toBeGreaterThanOrEqual(2);
  }
});

test("renders solution-generated visualization for a new imported problem", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-threshold",
    title: "Threshold Connectivity Review",
    slug: "threshold-connectivity-review",
    tags: ["Graph", "Offline", "DSU"],
    visualization: {
      kind: "graph",
      title: "Offline DSU Sweep",
      subtitle: "Sort edges and queries by threshold, then union allowed edges.",
      invariant: "Before answering a query, DSU contains exactly edges with weight <= limit.",
      input: "n=4, edges=[(2,3,1),(3,4,1),(1,2,100)], query=(1,4,1)",
      complexity: "O((M + Q) log M)",
      steps: [
        {
          title: "Sort by threshold",
          description: "Process the smallest query first and keep edges sorted.",
          state: {
            table: { "query limit": "1", "edge pointer": "0" },
            queue: ["(1,4,1)"],
          },
        },
        {
          title: "Union allowed edges",
          description: "Edges with weight 1 join nodes 2-3-4.",
          state: {
            array: [
              { value: "1", state: "muted" },
              { value: "2", state: "done" },
              { value: "3", state: "done" },
              { value: "4", state: "done" },
            ],
            pointers: [{ index: 1, label: "find(1)" }, { index: 3, label: "find(4)" }],
            result: "not connected",
          },
        },
      ],
    },
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Template: Solution-generated")).toBeInTheDocument();
  expect(screen.getByText("Offline DSU Sweep")).toBeInTheDocument();
  expect(screen.getByText("query limit")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("Union allowed edges")).toBeInTheDocument();
  expect(screen.getByText("not connected")).toBeInTheDocument();
});
