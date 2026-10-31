# MCP Workbench 项目版本管理与一键回退指南

本项目内置了基于 Git 的**本地原子快照与安全回滚机制（Project Snapshot & Rollback Engine）**，确保您在进行二次开发、试验新功能或接入智能体工具时，即使改错了也能秒级恢复。

---

## 1. 核心指令清单

在交互控制台（双击 `start-cli.bat` 或运行 `node ./micro_agent/cli_frontend.mjs`）中，您可以直接使用以下命令：

| 命令 | 说明 | 示例 |
| :--- | :--- | :--- |
| `history [limit]` | 查看工作区修改状态及历史快照记录 | `history` 或 `history 10` |
| `snapshot <名称> [描述]` | 为当前整个项目创建原子快照（打标签） | `snapshot "before-agent-tools" "接入Agent前备份"` |
| `diff [目标版本]` | 预览当前代码与指定快照/版本的修改差异 | `diff v0.0.3-baseline` |
| `rollback <目标版本>` | 一键将项目代码和配置安全回退到指定快照 | `rollback snapshot-20261031_065027-add-version-manager` |

---

## 2. 安全保护机制（防误删 / 防改坏）

1. **自动前置备份（Pre-Rollback Safety Backup）**：
   - 当您执行 `rollback` 时，如果当前工作区存在尚未提交的临时改动，系统会**自动在回滚前为您的改动生成一个紧急备份标签**（如 `backup_before_rollback_<时间戳>`）。
   - 即使您后悔回退，只需输入 `rollback <备份标签>`，即可瞬间找回之前的代码。

2. **忽略临时运行时文件**：
   - 快照系统由严格的 `.gitignore` 保护，只会持久化项目源码、配置文件与文档，不会将网关进程锁文件（`.workbench-daemon.lock.json`）或临时日志纳入历史。

---

## 3. 通过 MCP 工具协议调用

网关还暴露了 3 个元工具，允许外部 AI Agent（如 Antigravity / Cursor）自主管理版本：
- `studio__project__history`：查询历史记录
- `studio__project__snapshot`：创建快照
- `studio__project__rollback`：执行回退
