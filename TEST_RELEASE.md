# CareerMatch 用户测试版（仅限受邀测试者）

这个文件夹是部署到云服务器上的用户测试版。网站可以从公网访问，但每个页面、每个接口和每个文件都要先输入测试密码。

这份说明是项目操作清单，不是法律意见。

## 这一版包含什么

| | |
|---|---|
| 访问 | 浏览器原生的密码框，用户名随便填，密码是你发给测试者的那个。所有页面都标记为禁止搜索引擎收录。 |
| 职位来源 | Arbeitnow、21 个雇主官网招聘页、49 个 Greenhouse 公司招聘页、15 个 Lever 公司招聘页。**不含 Ashby。** |
| 职位数量（2026-11-07 本机快照） | 约 7,700 个。Mannheim 市内约 400 个，Manchester 市内约 260 个。 |
| AI 匹配 | multilingual-e5-small 模型在测试者的浏览器里运行，简历不离开浏览器。 |
| 保护措施 | 没有配置密码时，网站整体关闭（返回 503）。即使把服务改成公开模式而没有密码门，代码也只会加载 Arbeitnow，不会加载其他来源。 |

**决定记录**：Greenhouse、Lever 和雇主官网的来源审查只覆盖本地使用。把它们放进"仅受邀测试者"的服务器，是项目负责人 2026-11-08 的决定，不是新的法律审查。Ashby 被排除，因为它的文档说该接口供公司自己的招聘页使用。

## 上线前清单（你本人完成）

1. **托管账号**：自己注册（推荐 Hetzner Cloud，德国机房）。开通前确认当前价格，并接受它的数据处理协议（DPA）。
2. **运营者信息**：真实姓名、可以收信的地址、你会查看的邮箱。这些会显示在网站的隐私页。不要使用学校的名称或地址，除非学校同意。
3. **托管说明**（`CAREERMATCH_HOST_DISCLOSURE`）：写一段话，说明托管公司、服务器所在地、托管方保留哪些连接日志、保留多久。**内容以你的托管账号里的实际信息为准，不要猜。** 本配置里的 Caddy 没有开启访问日志，应用本身也不记录访客 IP。
4. **测试密码**：至少 12 位，随机生成。不要和你的其他密码相同。
5. **测试者**：只把链接和密码发给你邀请的人，链接和密码最好分开发。告诉他们：
   - 可以用自己的简历，简历只在他们的浏览器里处理；也可以用示例简历；
   - 这是课程项目的测试版；
   - 参加是自愿的。
6. 以上都完成后，把 `.env` 里的 `CAREERMATCH_PUBLIC_RELEASE_CONFIRMED` 和 `CAREERMATCH_PRIVACY_VERIFIED` 设为 `1`。
7. **定好下线日期**（例如测试结束后、最迟 12 月 10 日）。到期按文末"下线"步骤操作。

## 部署步骤（以 Hetzner 为例）

1. 在 Hetzner Cloud 创建服务器：
   - 系统：Ubuntu 24.04
   - 规格：至少 2 vCPU / 4 GB 内存。2026-11-09 Cost-Optimized 系列无货，用 Regular Performance 的 CPX22（€19.99/月或 €0.032/小时，不含增值税）。手把手步骤见 `FIN6080/Hetzner部署手把手_2026-11-09.md`
   - 机房：Nürnberg 或 Falkenstein
   - 添加你的 SSH 公钥
2. 记下服务器 IPv4，例如 `203.0.113.10`。你的网址是 `203-0-113-10.sslip.io`：把点换成横线，后面加 `.sslip.io`。这样不用买域名，HTTPS 证书会自动申请。
3. 在你的电脑上把整个文件夹传到服务器：

```bash
scp -r "用户测试版_受邀测试" root@203.0.113.10:/opt/careermatch
```

4. 登录服务器，安装 Docker：

```bash
ssh root@203.0.113.10
```

```bash
apt-get update && apt-get install -y docker.io docker-compose-v2
```

5. 创建配置文件，然后按上面的清单填写每一项。`SITE_HOST` 填 `203-0-113-10.sslip.io`，`CAREERMATCH_SITE_URL` 填 `https://203-0-113-10.sslip.io`。

```bash
cd /opt/careermatch && cp .env.test-release.example .env && nano .env
```

6. 构建并启动。第一次构建要下载依赖和约 135 MB 的 AI 模型，大约需要 5–10 分钟：

```bash
docker compose up -d --build
```

7. 查看日志：

```bash
docker compose logs -f app
```

   - 如果配置不完整，会显示 "NOT started" 和缺少的项目。
   - 第一次启动时，后台任务会逐个抓取全部 87 个来源，并给职位标题计算 AI 向量。完成需要约 30–60 分钟（雇主官网有访问间隔限制），之后每天自动刷新一次。
8. 用浏览器打开 `https://203-0-113-10.sslip.io`，输入密码，用示例简历走一遍流程。匹配页应显示 "✦ AI matching on"。

## 测试期间

- 更新代码：把文件夹重新上传，然后运行 `docker compose up -d --build`。职位数据保存在 Docker 数据卷 `jobs` 里，不会丢失。
- 服务器重启后，网站会自动启动（`restart: unless-stopped`）。

## 下线

以下命令会停止网站，并删除职位数据和证书：

```bash
cd /opt/careermatch && docker compose down -v
```

然后在 Hetzner 控制台删除服务器，计费才会停止。
