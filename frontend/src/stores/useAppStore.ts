import { create } from "zustand";

import type { AIExplain } from "../lib/schemas";

export const LANGUAGES = ["python", "c", "cpp", "java", "javascript", "typescript", "golang"] as const;

type AppState = {
  language: string;
  recentProblemId: string | null;
  setLanguage: (language: string) => void;
  setRecentProblemId: (problemId: string) => void;
  getDraft: (problemId: string, language: string) => string;
  setDraft: (problemId: string, language: string, code: string) => void;
  getCachedExplain: (submissionId: string) => AIExplain | null;
  setCachedExplain: (submissionId: string, explain: AIExplain) => void;
};

export const useAppStore = create<AppState>((set) => ({
  language: localStorage.getItem("lightningarena.language") ?? "python",
  recentProblemId: localStorage.getItem("lightningarena.recentProblem"),
  setLanguage: (language) => {
    localStorage.setItem("lightningarena.language", language);
    set({ language });
  },
  setRecentProblemId: (problemId) => {
    localStorage.setItem("lightningarena.recentProblem", problemId);
    set({ recentProblemId: problemId });
  },
  getDraft: (problemId, language) => localStorage.getItem(`lightningarena.draft.${problemId}.${language}`) ?? "",
  setDraft: (problemId, language, code) => {
    localStorage.setItem(`lightningarena.draft.${problemId}.${language}`, code);
  },
  getCachedExplain: (submissionId) => {
    const raw = localStorage.getItem(`lightningarena.ai.explain.${submissionId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      localStorage.removeItem(`lightningarena.ai.explain.${submissionId}`);
      return null;
    }
  },
  setCachedExplain: (submissionId, explain) => {
    localStorage.setItem(`lightningarena.ai.explain.${submissionId}`, JSON.stringify(explain));
  },
}));
