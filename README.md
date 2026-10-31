# 🛠️ MCP Workbench (v0.0.3)

> **单入口 MCP 网关工作台、轻量级隐式进程池与纯本地微智能体开发环境**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.0.0-green.svg)](https://nodejs.org/)
[![Status](https://img.shields.io/badge/Status-Stable%20Verified-blue.svg)]()
[![License](https://img.shields.io/badge/License-Private-lightgrey.svg)]()

---

## 📖 核心特性

- 🎯 **单入口统一管理（Single Entrypoint）**：外部客户端（Cursor、Claude、Antigravity 等）只需接入统一入口，即可共享所有下游服务（目前挂载 **35 个高频工具**）。
- ⚡ **纯本地零 Token 消耗（Local-First）**：内置基于状态机的 Micro-Agent 测试体系，不依赖外部付费 LLM API 即可完成自主工具链感知、编排与端到端测试。
- 🧱 **Autodesk Revit 2018 工业级直控**：成功纳管 Revit 2018 Python 桥接服务，实测端到端获取模型与标高耗时仅 **73ms**。
- 🔕 **全隐式守护（Zero Window Popups）**：Windows 底层注入 `CREATE_NO_WINDOW`，所有子进程后台隐式运行，拒绝黑框弹窗打扰。
- 🛡️ **项目版本管理与一键安全回退（Snapshots & Rollback）**：内置原子快照机制，随时 `snapshot` 记录成果，改错代码随时 `rollback` 安全复原。

---

## 📂 工作区目录分类与结构

```text
F:\mcp-workbench-prototype-v0.0.3\
├── docs/                     # 系统规格、架构设计与版本管理指南
│   ├── SPECIFICATION_v0.0.3.md # 协议与设计规格说明
│   ├── ARCHITECTURE.md       # 架构设计与分类全景说明
│   └── VERSION_CONTROL.md    # 项目版本管理与一键回退指南
├── src/                      # 网关核心 TypeScript 源码 (Daemon, Pool, Shim, Binder)
├── dist/                     # 编译生成 / 运行时的 JavaScript 模块
├── micro_agent/              # 纯本地微智能体与交互式控制台模块
│   ├── core/                 # 底层 JSON-RPC 客户端与 ANSI 配置
│   ├── cli/                  # REPL 交互引擎、参数向导与命令路由
│   │   └── commands/         # status, tools, call, servers, clients, version 指令
│   ├── cli_frontend.mjs      # 控制台启动门面
│   └── test_agent.mjs        # 微智能体 6 大端到端应用场景测试
├── scripts/                  # 辅助维护脚本
├── workbench.json            # 网关配置文件与纳管服务清单
├── start-cli.bat             # Windows 一键交互控制台启动脚本
└── package.json              # 项目配置文件
```

---

## 🚀 快速开始

### 1. 一键启动交互控制台
直接**双击运行根目录下的 `start-cli.bat`**，或在命令行中运行：
```powershell
node ./micro_agent/cli_frontend.mjs
```
将自动在后台无感唤醒网关，并进入 `mcp-workbench >` 交互式命令提示符。

### 2. 高频常用命令
- `status`：查看网关运行状态、已纳管子服务（math_ops, sys_clock, revit2018 等）
- `tools`：列出当前挂载的 35 个顶层工具
- `call <工具名>`：向导式调用工具（例如 `call revit2018__get_revit_context`）
- `scan`：扫描本机安装的 AI 客户端（Cursor, Claude 等）
- `history`：查看工作区修改状态与历史快照
- `snapshot <名称> [说明]`：保存当前项目为快照
- `rollback <目标标签/提交ID>`：一键回退到指定快照

---

## 🧪 自动化测试验证

```powershell
# 1. 运行网关底层 8 大核心集成验收测试
npm run verify

# 2. 运行纯本地微智能体 6 大端到端业务场景测试
npm run agent:test
```

---

## 📚 详细文档索引
- [架构设计与各层说明 (ARCHITECTURE.md)](docs/ARCHITECTURE.md)
- [版本快照与一键回退指南 (VERSION_CONTROL.md)](docs/VERSION_CONTROL.md)
- [底层规格说明书 (SPECIFICATION_v0.0.3.md)](docs/SPECIFICATION_v0.0.3.md)
