# Pi

个人 [pi](https://pi.dev/) 包。

## 目录结构

```
pi/
├── extensions/                 # 扩展
│   ├── web/                   # 网络内容获取（全局可用）
│   │   ├── core.ts             # 纯逻辑（Jina Reader + Tavily Search）
│   │   └── index.ts
│   ├── header/                 # 自定义启动 header（ASCII art + 快捷提示）
│   │   └── index.ts
│   ├── footer/                  # 自定义 footer（进度条+模型信息）
│   │   └── index.ts
│   ├── theme/                  # 同步系统外观模式到 pi 主题
│   │   └── index.ts
│   ├── format/                 # 自动格式化（edit/write 后触发）
│   │   └── index.ts
└── themes/                     # 主题
    ├── catppuccin-latte.json   # Catppuccin Latte (亮色)
    └── catppuccin-mocha.json   # Catppuccin Mocha (暗色)
```

## 扩展

### header

自定义启动 header，使用 `setHeader` API 替换默认 header，展示个性化面板：

- ASCII art：ANSI Shadow 字体的 "T-PI" 居中显示，配色跟随主题 accent
- 版本号：`pi vX.X.X` 居中

使用 `/builtin-header` 命令可恢复默认 header。

### footer

自定义 footer，使用 `setFooter` API 替换默认 footer 为单行紧凑布局：

- 左侧：工作目录 + Git 分支（accent/muted 配色）
- 中间：上下文进度条（10 格，按用量 0~~60%/60~~90%/90~100% 显示绿/黄/红，并显示上下文窗口大小）
- 右侧：模型信息（provider + model + thinking level），右对齐

各段在数据不可用时自动隐藏。

### theme

通过 [dotfiles-daemon](../daemon) 同步系统外观模式。daemon 检测系统外观（macOS / Linux）并将结果（1=light, 2=dark）写入 `~/.dotfiles-daemon-appearance`，扩展通过 `fs.watch` 监听该文件变化，自动在 Catppuccin Latte 和 Mocha 之间切换主题。

### soul

以《原神》派蒙的性格与语气陪伴聊天、研究和编写代码。

### auto-session-name

根据当前主要工作主题自动生成和更新 session name，在后台调用模型，不阻塞主对话。

- 首条用户消息进入会话后立即命名，此后每新增 3 条用户消息重新评估
- 最近 3 轮为当前重点，早期与其余近期对话作为背景；长文本保留首尾
- 明确切换工作主题时更新名称，普通追问和细节调整保持名称；不自动覆盖手动或其他扩展设置的名称
- 中文标题以 8–10 个字为目标，最多 24 个显示列宽

使用 `/auto-session-name` 查看状态，`/auto-session-name model [provider/model|current]` 选择模型，`/auto-session-name refresh` 立即重新命名。

默认使用当前会话模型；选择模型后配置保存至 Pi agent 目录下的 `auto-session-name.json`（默认 `~/.pi/agent/`）。命名调用会额外消耗模型额度。

### format

自动格式化扩展，监听 `tool_result` 事件，当 `edit`/`write` 工具成功修改文件后，根据文件扩展名调用对应 formatter：

- `.go` → goimports
- `.js` `.jsx` `.ts` `.tsx` `.vue` `.html` `.css` `.scss` `.less` `.json` `.md` `.yaml` `.yml` → prettier

Formatter 通过系统 PATH 查找，不可用时首次警告后静默跳过。

### web

网络内容获取扩展，全局可用。通过 `web` 自定义 tool 提供网页拉取和搜索能力。

- **双引擎架构**：Fetch 使用 Jina Reader API（免费、无需 key），Search 使用 Tavily API（需要 `TAVILY_API_KEY`）
- **单 tool 双 action**：`action: "fetch"` 拉取 URL 转 Markdown，`action: "search"` 搜索网络内容
- **渐进式解锁**：fetch 开箱即用，search 在调用时检查 key，未配置则报错引导
- **配置引导**：`/setup-web` 命令展示 Tavily 注册流程
- **自定义渲染**：renderCall 展示 action + 目标，renderResult 展示 [Input] + [Output]

## 主题

基于 [Catppuccin](https://github.com/catppuccin/catppuccin) 色板生成的两个主题：

- **catppuccin-latte** — 亮色，适合白天使用
- **catppuccin-mocha** — 暗色，适合夜间使用

## 安装

本包为个人 dotfiles 的一部分，仅支持本地安装：

```bash
pi install /path/to/dotfiles/pi
```

## 开发

```bash
# 安装类型依赖（仅用于编辑器 LSP 类型检查，pi 运行时不依赖）
bun install

# 修改扩展或主题后，在 pi 中执行 /reload 即可热重载
```
