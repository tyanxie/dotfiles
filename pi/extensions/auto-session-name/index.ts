import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  getAgentDir,
  type ExtensionAPI,
  type ExtensionContext,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
  namingPrompt,
  normalizeTitle,
  parseConfig,
  readState,
  readText,
  type NamingConfig,
  type NamingState,
} from "./core";

const STATE_TYPE = "auto-session-name";
const UPDATE_INTERVAL = 3;
const ACTIVE_DELAY_MS = 60_000;

export default function (pi: ExtensionAPI) {
  const configPath = join(getAgentDir(), "auto-session-name.json");
  let state: NamingState | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let stopped = false;
  let applyingName: string | undefined;
  let failedUserEntryId: string | undefined;

  function cancel(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
    request?.abort();
    request = undefined;
  }

  function loadConfig(): NamingConfig {
    return existsSync(configPath)
      ? parseConfig(JSON.parse(readFileSync(configPath, "utf8")))
      : {};
  }

  function restore(ctx: ExtensionContext): void {
    cancel();
    state = undefined;
    failedUserEntryId = undefined;
    // 名称是整个 session 的元信息，恢复最后一次命名记录而不是旧分支的名称
    for (const entry of ctx.sessionManager.getEntries()) {
      if (entry.type === "custom" && entry.customType === STATE_TYPE)
        state = readState(entry.data);
    }
  }

  function namingCandidate(ctx: ExtensionContext, force: boolean) {
    const name = pi.getSessionName();
    if (!force && name && name !== state?.name) return;
    const branch = ctx.sessionManager.getBranch();
    const users = branch.filter(
      (entry) => entry.type === "message" && entry.message.role === "user",
    );
    const latestUser = users.at(-1);
    if (!latestUser) return;
    const checkpoint = users.findIndex(
      (entry) => entry.id === state?.userEntryId,
    );
    const newUsers =
      checkpoint < 0 ? users.length : users.length - checkpoint - 1;
    if (
      !force &&
      (latestUser.id === failedUserEntryId ||
        (name && newUsers < UPDATE_INTERVAL))
    )
      return;

    return {
      name,
      userEntryId: latestUser.id,
      branch,
      userEntryIds: users.map((entry) => entry.id),
    };
  }

  function buildConversation(
    branch: SessionEntry[],
    userEntryIds: string[],
  ): string {
    // 初始请求保留整体目标，近期九轮识别真正的任务切换；只提取有限正文
    const selectedUsers = new Set([
      ...userEntryIds.slice(0, 3),
      ...userEntryIds.slice(-9),
    ]);
    const recentUsers = new Set(userEntryIds.slice(-9));
    const rounds: { user: string; assistant: string; recent: boolean }[] = [];
    let round: (typeof rounds)[number] | undefined;
    for (const entry of branch) {
      if (entry.type !== "message") continue;
      if (entry.message.role !== "user" && entry.message.role !== "assistant")
        continue;
      if (entry.message.role === "user") {
        round = selectedUsers.has(entry.id)
          ? {
              user: readText(entry.message.content)
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 600),
              assistant: "",
              recent: recentUsers.has(entry.id),
            }
          : undefined;
        if (round) rounds.push(round);
      } else if (round) {
        const text = readText(entry.message.content)
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 400);
        if (text)
          round.assistant = `${round.assistant}\n${text}`.trim().slice(-400);
      }
    }
    return rounds
      .map(
        (round) =>
          `[${round.recent ? "近期对话" : "早期目标"}] 用户：${round.user}\n助手：${round.assistant}`,
      )
      .join("\n");
  }

  async function generate(ctx: ExtensionContext, force = false): Promise<void> {
    if (stopped || request) return;
    const current = namingCandidate(ctx, force);
    if (!current) return;
    const conversation = buildConversation(
      current.branch,
      current.userEntryIds,
    );
    if (!conversation) return;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(
      () => controller.abort(new Error("Session naming timed out")),
      30_000,
    );
    try {
      const config = loadConfig();
      const model =
        config.provider && config.model
          ? ctx.modelRegistry.find(config.provider, config.model)
          : ctx.model;
      if (!model) throw new Error("Session naming model is unavailable");
      if (!ctx.modelRegistry.hasConfiguredAuth(model))
        throw new Error(
          `No authentication configured for ${model.provider}/${model.id}`,
        );
      const response = await ctx.modelRegistry
        .streamSimple(
          model,
          {
            messages: [
              {
                role: "user",
                content: namingPrompt(current.name, conversation),
                timestamp: Date.now(),
              },
            ],
          },
          {
            signal: controller.signal,
            reasoning: "minimal",
            // 与主对话使用不同的请求标识，避免复用主对话的 provider 连接状态
            sessionId: randomUUID(),
          },
        )
        .result();
      if (stopped || request !== controller) return;
      if (controller.signal.aborted)
        throw new Error("Session naming timed out");
      if (response.stopReason === "error" || response.stopReason === "aborted")
        throw new Error(response.errorMessage ?? "Session naming failed");
      const name = normalizeTitle(readText(response.content));
      if (!name) throw new Error("Session naming returned an empty title");
      if (pi.getSessionName() !== current.name) return;
      state = { name, userEntryId: current.userEntryId };
      if (name !== current.name) {
        applyingName = name;
        pi.setSessionName(name);
      }
      pi.appendEntry(STATE_TYPE, state);
      failedUserEntryId = undefined;
      if (force && ctx.hasUI) ctx.ui.notify(`Session name: ${name}`, "info");
    } catch (error) {
      if (stopped || request !== controller) return;
      failedUserEntryId = current.userEntryId;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[auto-session-name] ${message}`);
      if (ctx.hasUI)
        ctx.ui.notify(`Session naming failed: ${message}`, "warning");
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = undefined;
    }
  }

  function schedule(ctx: ExtensionContext): void {
    if (stopped || timer || request || !namingCandidate(ctx, false)) return;
    timer = setTimeout(() => {
      timer = undefined;
      void generate(ctx);
    }, ACTIVE_DELAY_MS);
  }

  pi.on("session_start", (_event, ctx) => {
    stopped = false;
    restore(ctx);
  });
  pi.on("session_tree", (_event, ctx) => restore(ctx));
  pi.on("agent_start", (_event, ctx) => schedule(ctx));
  pi.on("message_end", (event, ctx) => {
    if (event.message.role !== "user") return;
    // 新请求出现时取消旧摘录的命名，避免较晚完成的旧结果覆盖近期主题
    cancel();
    schedule(ctx);
  });
  pi.on("agent_settled", (event, ctx) => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (event.aborted) cancel();
    else void generate(ctx);
  });
  pi.on("session_info_changed", (event) => {
    if (applyingName !== undefined && event.name === applyingName) {
      applyingName = undefined;
      return;
    }
    applyingName = undefined;
    cancel();
    state = undefined;
  });
  pi.on("session_shutdown", () => {
    stopped = true;
    cancel();
  });

  pi.registerCommand("auto-session-name", {
    description:
      "Session naming: status | model [provider/model|current] | refresh",
    handler: async (args, ctx) => {
      const [action = "status", ...rest] = args
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      try {
        if (action === "status") {
          const config = loadConfig();
          ctx.ui.notify(
            `Config: ${configPath}\nModel: ${config.provider ? `${config.provider}/${config.model}` : "current session model"}\nName: ${pi.getSessionName() ?? "(none)"}\nAutomatic updates: ${!pi.getSessionName() || pi.getSessionName() === state?.name ? "enabled" : "paused for an externally set name"}`,
            "info",
          );
          return;
        }
        if (action === "model") {
          let selection = rest.join(" ");
          if (!selection) {
            if (!ctx.hasUI)
              throw new Error("Specify provider/model or current");
            selection =
              (await ctx.ui.select("Session naming model", [
                "current",
                ...ctx.modelRegistry
                  .getAvailable()
                  .map((model) => `${model.provider}/${model.id}`),
              ])) ?? "";
            if (!selection) return;
          }
          const separator = selection.indexOf("/");
          if (selection !== "current" && separator < 1)
            throw new Error("Use provider/model or current");
          const config =
            selection === "current"
              ? {}
              : parseConfig({
                  provider: selection.slice(0, separator),
                  model: selection.slice(separator + 1),
                });
          if (selection !== "current") {
            const model = ctx.modelRegistry.find(
              config.provider!,
              config.model!,
            );
            if (!model || !ctx.modelRegistry.hasConfiguredAuth(model))
              throw new Error(
                "Select an available model with configured authentication",
              );
          }
          mkdirSync(getAgentDir(), { recursive: true });
          writeFileSync(
            configPath,
            JSON.stringify(config, null, 2) + "\n",
            "utf8",
          );
          cancel();
          failedUserEntryId = undefined;
          ctx.ui.notify(
            `Session naming model: ${selection}\nSaved to ${configPath}`,
            "info",
          );
          return;
        }
        if (action === "refresh") {
          if (pi.getSessionName() && pi.getSessionName() !== state?.name) {
            if (
              !ctx.hasUI ||
              !(await ctx.ui.confirm(
                "Replace the existing name?",
                "Automatic updates will manage the generated name.",
              ))
            )
              return;
          }
          cancel();
          await generate(ctx, true);
          return;
        }
        ctx.ui.notify(
          "Usage: /auto-session-name [status | model [provider/model|current] | refresh]",
          "warning",
        );
      } catch (error) {
        ctx.ui.notify(
          error instanceof Error ? error.message : String(error),
          "error",
        );
      }
    },
  });
}
