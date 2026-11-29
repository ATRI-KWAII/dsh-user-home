# Domain Docs

工程技能在探索代码库时，如何消费本仓库的领域文档。

## 探索之前先读这些

- **`GLOSSARY.md`**（仓库根目录）。
- **`docs/adr/`**：读与你要改动的区域相关的 ADR。

本仓库是**单上下文**布局：

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-....md
│   └── 0002-....md
└── src/
```

如果这些文件不存在，**静默继续**。不要指出它们缺失，也不要建议提前创建。`/domain-modeling` 技能（经由 `/grill-with-docs` 和 `/improve-codebase-architecture` 触达）会在术语或决策真正被确定时按需生成。

## 使用 glossary 的词汇

当你的输出要命名一个领域概念时（issue 标题、重构提案、假设、测试名等），用 `GLOSSARY.md` 里定义的词。不要漂移到 glossary 明确回避的同义词。

如果你需要的概念还不在 glossary 里，这是一个信号：要么你在发明项目并不使用的语言（重新考虑），要么存在真实的空白（记下来交给 `/domain-modeling`）。

## 标记 ADR 冲突

如果你的输出与某个已有 ADR 矛盾，明确指出来，而不是悄悄覆盖：

> _与 ADR-0007（event-sourced orders）矛盾，但因为……值得重新讨论。_
