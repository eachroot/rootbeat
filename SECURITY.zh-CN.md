# 安全报告

[English](SECURITY.md) · **简体中文**

## 报告问题

请勿公开漏洞细节、复现方法或受影响的部署信息。

1. 查看[仓库安全页面](https://github.com/eachroot/rootbeat/security)。如果有 **Report a vulnerability** 按钮，请使用它私下联系维护者。
2. 若入口未开放，请[申请私密联络方式](https://github.com/eachroot/rootbeat/issues/new?title=Private%20contact%20request)，内容只写需要私密沟通渠道，等待维护者安排。公开标题和正文请勿包含技术细节。
3. 在私密渠道中提供提交版本、架构、组件、影响范围和使用临时本地实例的最小复现步骤。请脱敏凭据和个人数据，切勿发送真实数据库、安装命令或 SSH 黑名单。

## 范围与核验

多个构建都显示 `0.2.0`。尽量给出确切提交或程序摘要，并注明问题涉及 Hub、Agent、管理面板、安装器还是主题。如果已经在 `main` 上验证，请同时说明结果。

部署时将 Hub 监听端口放在 HTTPS 反向代理之后，限制备份和配置文件的访问权限，轮换任何已暴露的节点凭据。详见 [Hub 指南](hub/README.zh-CN.md)和 [Agent 指南](USAGE.zh-CN.md)。
