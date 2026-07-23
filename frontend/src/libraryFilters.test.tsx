import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";

import { api, type ProblemListResult } from "./lib/api";
import { LibraryPage } from "./main";

const problemResult: ProblemListResult = {
  data: [
    {
      id: "problem-1",
      title: "Two Sum",
      slug: "two-sum",
      difficulty: "easy",
      tags: ["Array", "Two Pointers"],
      total_submissions: 0,
      accepted_submissions: 0,
      ac_rate: 0,
      is_completed: false,
      is_public: true,
      mode: "both",
      created_at: "2026-06-16T00:00:00Z",
    },
  ],
  pagination: { page: 1, page_size: 20, total: 1, completed: 0, total_pages: 1 },
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function renderLibraryHarness(onPreloadWorkbench = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  function Harness() {
    const [filters, setFilters] = useState({
      keyword: "",
      difficulty: "",
      tags: "Two Pointers",
      page: 1,
    });
    const [showLibrary, setShowLibrary] = useState(true);

    return (
      <QueryClientProvider client={queryClient}>
        {showLibrary ? (
          <LibraryPage
            selectedId={null}
            filters={filters}
            locale="zh"
            currentUser={null}
            onFiltersChange={setFilters}
            onSelect={() => setShowLibrary(false)}
            onPreloadWorkbench={onPreloadWorkbench}
            onGraph={vi.fn()}
          />
        ) : (
          <button type="button" onClick={() => setShowLibrary(true)}>返回题库</button>
        )}
      </QueryClientProvider>
    );
  }

  return render(<Harness />);
}

test("preloads workbench modules when a user shows intent to open a problem", async () => {
  vi.spyOn(api, "problemList").mockResolvedValue(problemResult);
  const onPreloadWorkbench = vi.fn();

  renderLibraryHarness(onPreloadWorkbench);

  const problemButton = await screen.findByRole("button", { name: /two-sum/i });
  fireEvent.pointerEnter(problemButton);

  expect(onPreloadWorkbench).toHaveBeenCalledTimes(1);
});

test("reset library filters survives leaving and returning to the library", async () => {
  vi.spyOn(api, "problemList").mockResolvedValue(problemResult);

  renderLibraryHarness();

  const tagInput = screen.getByPlaceholderText("标签，如 Array 或 AI");
  expect(tagInput).toHaveValue("Two Pointers");

  fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
  expect(tagInput).toHaveValue("");

  fireEvent.click(await screen.findByRole("button", { name: /two-sum/i }));
  fireEvent.click(screen.getByRole("button", { name: "返回题库" }));

  expect(screen.getByPlaceholderText("标签，如 Array 或 AI")).toHaveValue("");
});
