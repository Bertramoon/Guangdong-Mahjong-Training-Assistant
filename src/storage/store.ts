import type { AIProviderConfig } from '../ai/provider';
import type { RobotDifficulty } from '../robot/difficulty';
import { resolveRobotDifficulty } from '../robot/difficulty';
import { ATTEMPT_LIMIT, validAttempts, validReview, type Attempt, type Review } from '../review/decision';
import type { TileType } from '../engine/types';

const KEYS = {
  AI_CONFIG: 'mahjong_ai_config',
  GAME_HISTORY: 'mahjong_game_history',
  SETTINGS: 'mahjong_settings',
  TUTORIAL_SEEN: 'mahjong_tutorial_seen_v1',
} as const;

/** A storage failure should never prevent a player from opening or closing the guide. */
export function hasSeenTutorial(): boolean {
  try { return localStorage.getItem(KEYS.TUTORIAL_SEEN) === '1'; } catch { return false; }
}

export function markTutorialSeen(): void {
  try { localStorage.setItem(KEYS.TUTORIAL_SEEN, '1'); } catch { /* Guide remains available without storage. */ }
}

export interface AppSettings {
  autoAnalysis: boolean;
  robotDifficulty: RobotDifficulty;
  robotCanHu: boolean;
  robotOpenHand: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  autoAnalysis: false,
  robotDifficulty: 'off',
  robotCanHu: false,
  robotOpenHand: false,
};

const DEFAULT_AI_CONFIG: AIProviderConfig = {
  endpoint: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
};

export interface GameSummary {
  roundId?: string;
  date: string;
  winner: number | null;
  turns: number;
  ghostType: TileType;
  ghostValue: number;
  review?: Review;
}

/** Save AI config */
export function saveAIConfig(config: AIProviderConfig): void {
  localStorage.setItem(KEYS.AI_CONFIG, JSON.stringify(config));
}

/** Load AI config (returns default if not found or parse error) */
export function loadAIConfig(): AIProviderConfig {
  try {
    const raw = localStorage.getItem(KEYS.AI_CONFIG);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    return { ...DEFAULT_AI_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

/** Save app settings */
export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

/** Load app settings (returns default if not found) */
export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      robotDifficulty: resolveRobotDifficulty(parsed),
    };
    // 迁移：移除已废弃的旧字段 robotSmartDiscard
    delete (settings as { robotSmartDiscard?: unknown }).robotSmartDiscard;
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export const HISTORY_LIMIT = 20;

function readSummary(item: GameSummary): GameSummary[] {
  const maxValue = { wan: 9, tiao: 9, tong: 9, feng: 4, jian: 3 };
  if (!item || typeof item.date !== 'string' || !Number.isFinite(Date.parse(item.date)) ||
    ![null, -1, 0, 1, 2, 3].includes(item.winner) || !Number.isSafeInteger(item.turns) || item.turns < 0 ||
    typeof item.ghostType !== 'string' || !Object.prototype.hasOwnProperty.call(maxValue, item.ghostType) ||
    !Number.isInteger(item.ghostValue) || item.ghostValue < 1 || item.ghostValue > maxValue[item.ghostType]) return [];
  const { date, winner, turns, ghostType, ghostValue, review } = item;
  const summary: GameSummary = { date, winner, turns, ghostType, ghostValue };
  if (typeof item.roundId === 'string' && item.roundId) summary.roundId = item.roundId;
  if (review && validReview(review)) {
    for (const step of review.steps) {
      if (step.recent !== undefined) step.recent = validAttempts(step);
    }
    summary.review = { version: 1, seed: review.seed, steps: review.steps };
    // Bad or missing continuation data must not disable the public step-by-step review.
    if (Array.isArray(review.live) && review.live.length === review.steps.length) summary.review.live = review.live;
  }
  return [summary];
}

export function loadGameHistory(): GameSummary[] {
  try {
    const history = JSON.parse(localStorage.getItem(KEYS.GAME_HISTORY) ?? '[]');
    return Array.isArray(history) ? history.flatMap(readSummary).slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveGameHistory(history: GameSummary[]): boolean {
  try {
    localStorage.setItem(KEYS.GAME_HISTORY, JSON.stringify(history.slice(0, HISTORY_LIMIT)));
    return true;
  } catch {
    return false;
  }
}

export function saveGameSummary(summary: GameSummary): boolean {
  const history = loadGameHistory();
  if (summary.roundId && history.some(g => g.roundId === summary.roundId)) return true;
  return saveGameHistory([summary, ...history]);
}

/** Only advance this step. Another tab may have finished a game since the review opened. */
export function recordPracticeAttempt(item: GameSummary, index: number, attempt?: Attempt): boolean {
  const step = item.review?.steps[index];
  if (!step) return false;
  const history = loadGameHistory();
  const match = history.find(g => item.roundId ? g.roundId === item.roundId :
    g.date === item.date && g.review?.seed === item.review?.seed);
  const stored = match?.review?.steps[index];
  step.attempts = Math.max(stored?.attempts ?? 0, step.attempts) + 1;
  if (attempt) step.recent = [...(stored?.recent ?? step.recent ?? []), attempt].slice(-ATTEMPT_LIMIT);
  if (!stored) return false;
  stored.attempts = step.attempts;
  if (attempt) stored.recent = step.recent;
  return saveGameHistory(history);
}
