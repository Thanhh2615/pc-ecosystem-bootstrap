import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import * as path from "node:path";

const MAX_TITLE_LENGTH = 72;
const INLINE_MARKER_PREFIX = /^(?:\[(?:hermes role|hermes task):\s*[^\]\r\n]+\]\s*)+/i;
const SKIP_BLOCK_START = /^<(file|pasted_content|engineering-brief|hermes-role-contract|system-reminder|instructions)\b/i;

const WRAPPER_LINE_PATTERNS: readonly RegExp[] = [
  /^<\/?(?:file|pasted_content|engineering-brief|hermes-role-contract|system-reminder|instructions)\b/i,
  /^please carry out this task\b/i,
  /^continue work from the prior orca\b/i,
  /^you are working inside orca\b/i,
  /^you are the explicit\b/i,
  /^read the cached native\b/i,
  /^follow workspace rules\b/i,
  /^role:\s*[a-z0-9_-]+$/i,
  /^={3,}\s*(?:task|context|handoff|brief)\s*={3,}$/i,
  /^\[(?:context compaction|sessionnaming)\b/i,
  /^[{\[\]},]+$/,
  /^"[a-z0-9_-]+"\s*:/i,
  /^[-=*_]{3,}$/
];

const VAGUE_INPUTS = new Set([
  "hi", "hello", "hey", "yo", "alo", "ok", "oke", "okay", "test", "ping", "cls", "clear",
  "continue", "tiep tuc", "tiếp tục", "duoc chua", "được chưa", "xong chua", "xong chưa",
  "lam tiep", "làm tiếp", "help", "yes", "no"
]);

function resolveRepoName(cwd: string): string {
  const segments = cwd.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < segments.length - 1; i++) {
    const cur = segments[i].toLowerCase();
    if (cur === "workspaces" && i > 0 && segments[i - 1].toLowerCase() === "orca") return segments[i + 1];
    if (cur === "worktrees" && i > 0 && segments[i - 1].toLowerCase() === ".codex" && i + 2 < segments.length) {
      return segments[i + 2];
    }
  }
  return path.basename(cwd.replace(/[\\/]+$/, "")) || "workspace";
}

function sanitizeTitle(raw: string, maxLen: number = MAX_TITLE_LENGTH): string {
  const collapsed = raw.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (!collapsed || collapsed.length <= maxLen) return collapsed;
  const sliced = collapsed.slice(0, maxLen - 3).trimEnd();
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[\s,;:-]+$/, "")}...`;
}

function hasOrcaWrapper(rawText: string): boolean {
  const head = rawText.trimStart().slice(0, 400);
  return (
    /^<(?:file|pasted_content|engineering-brief)\b/i.test(head) ||
    /\bPlease carry out this task\b/i.test(head) ||
    /\bContinue work from the prior Orca\b/i.test(head) ||
    /\bYou are working inside Orca\b/i.test(head) ||
    /(?:^|\n)={3,}\s*TASK\s*={3,}(?:\r?\n|$)/i.test(head)
  );
}

function isVagueOpening(text: string): boolean {
  const normalized = text.replace(/[^\p{L}\p{N}\s_-]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
  return !normalized || VAGUE_INPUTS.has(normalized) || (normalized.length < 6 && !/[/_.-]/.test(normalized));
}

function extractRoleTag(rawText: string): string {
  const match = rawText.match(/(?:^|\n)\s*Role:\s*([a-zA-Z0-9_-]{2,24})\b/i) ?? rawText.match(/\[Hermes role:\s*([a-zA-Z0-9_-]{2,24})\]/i);
  return match ? match[1].toLowerCase() : "";
}

function findTopicLine(rawText: string, skipTagBlocks: boolean): string {
  let activeClosingTag: RegExp | null = null;
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim().replace(INLINE_MARKER_PREFIX, "").trim();
    if (!trimmed) continue;
    if (activeClosingTag) {
      if (activeClosingTag.test(trimmed)) activeClosingTag = null;
      continue;
    }
    if (skipTagBlocks) {
      const blockMatch = trimmed.match(SKIP_BLOCK_START);
      if (blockMatch) {
        const closeTag = new RegExp(`</${blockMatch[1]}\\s*>`, "i");
        if (!closeTag.test(trimmed)) activeClosingTag = closeTag;
        continue;
      }
    }
    if (WRAPPER_LINE_PATTERNS.some((pattern) => pattern.test(trimmed))) continue;
    const cleaned = trimmed.replace(/^#+\s*(?:objective|goal|task)?\s*:?\s*/i, "").replace(/^(?:objective|goal|task|details)\s*:\s*/i, "").replace(/^[-*]\s+/, "").trim();
    if (cleaned) return cleaned;
  }
  return "";
}

function deriveSessionTitle(rawText: string, cwd: string): string {
  const topic = findTopicLine(rawText, true) || findTopicLine(rawText, false);
  if (!topic || isVagueOpening(topic)) return "";
  const repo = resolveRepoName(cwd);
  const prefix = `[${repo}] `;
  const normalizedTopic = topic.toLowerCase().startsWith(prefix.toLowerCase()) ? topic.slice(prefix.length).trim() : topic;
  if (!normalizedTopic) return "";
  const role = extractRoleTag(rawText);
  const suffix = role ? ` (${role})` : "";
  const body = sanitizeTitle(normalizedTopic, Math.max(16, MAX_TITLE_LENGTH - prefix.length - suffix.length));
  return sanitizeTitle(`${prefix}${body}${suffix}`, MAX_TITLE_LENGTH);
}

export default function registerOrcaSessionNaming(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "set_session_name",
    label: "Set Session Name",
    description: "Set or update the current session's memorable display name (single line, max 72 chars, full UTF-8 Vietnamese diacritics).",
    parameters: Type.Object({
      name: Type.String({ description: "Memorable single-line session title (<= 72 chars) preserving Vietnamese diacritics." })
    }),
    async execute(_toolCallId, params) {
      const clean = sanitizeTitle(params.name);
      if (!clean) throw new Error("Session name cannot be empty.");
      await pi.setSessionName(clean);
      return { content: [{ type: "text", text: `Session named: ${clean}` }], details: { name: clean } };
    }
  });

  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return { action: "continue" };
    if (ctx.sessionManager.getEntries().some((e: { type?: string; message?: { role?: string } }) => e.type === "message" && e.message?.role === "user")) {
      return { action: "continue" };
    }
    const existingName = sanitizeTitle(pi.getSessionName() ?? "");
    const title = existingName || deriveSessionTitle(event.text, ctx.cwd);
    if (!title) return { action: "continue" };
    if (!existingName) await pi.setSessionName(title);
    if (!hasOrcaWrapper(event.text) || event.text.trimStart().startsWith(title)) return { action: "continue" };
    return { action: "transform", text: `${title}\n\n${event.text}` };
  });
}
