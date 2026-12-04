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

根据对话的整体任务自动生成和更新 Pi 原生 session name，默认使用当前会话模型，不阻塞主任务。

- 首条用户消息进入会话后立即在后台生成名称，不等待主任务结束
- 此后每新增 3 条用户消息，在消息进入会话后立即在后台检查整体主题，跟进步骤不改名，开始独立任务时更新
- 名称以 8–10 个中文字为目标，最多 24 个显示列宽（约 12 个中文字），英文与中文按列宽混合计算
- 结合最初 3 轮与最近 9 轮的有限用户与助手文本判断整体目标，不包含工具输出、thinking、图片或系统上下文
- 已有手动或其他扩展设置的名称不会自动覆盖；模型不可用或请求失败时保留原名称，不切换 provider
- `/auto-session-name`：查看当前模型、名称管理状态及配置路径
- `/auto-session-name model`：选择命名模型；也可使用 `/auto-session-name model provider/model` 直接指定
- `/auto-session-name model current`：恢复使用当前会话模型
- `/auto-session-name refresh`：立即重新生成名称，替换外部设置的名称前会确认

配置通过 Pi 的 `getAgentDir()` 定位，默认保存于 `~/.pi/agent/auto-session-name.json`。无需创建配置即可使用；选择模型后扩展自动保存，其他 Pi 实例在下次命名时读取。命名请求超时为 30 秒，额外模型费用或额度消耗由所选 provider 决定。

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
