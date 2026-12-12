# 念归域名分工

目标：`https://memora.jyonn.space` 由 GitHub Pages 托管前端，`https://api.memora.jyonn.space` 由腾讯云托管后端。旧的部署记录中把主域名写作腾讯云入口，那是切换前的历史状态，不作为新配置使用。

## 当前交付与边界

- `npm run build:pages -- pages-output` 无需数据库或运行密钥，只构建首页、虚构纪念页、虚构相册和它们用到的静态素材。`pages-output` 应是一个不存在的目录。真实姓名、邀请、照片、回忆、会话和环境文件不进入发布包。
- 现有登录、纪念空间、管理与邀请仍由腾讯云应用动态渲染。官网的登录、创建和隐私说明入口会跳转到 `api.memora.jyonn.space`。这是拆分的第一步，不是把所有动态页面迁成 Pages，也没有为正式站打开跨域 Cookie 或宽松跨域访问。
- 后续将已登录页、纪念空间和分享路由迁到静态前端时，应以版本化 JSON API 替代 HTML 表单。浏览器会话留在 API 域，允许来源须逐项限制为前端正式域，跨域写入同时校验来源与会话。必须回归登录、权限撤销、导出、图片保护，以及公开链接被直接打开时的行为。Pages 本身不能生成真实纪念页的服务端 HTML 或分享元信息，需要为搜索和分享另行设计，并验证前后路径兼容。

## 发布顺序

1. 腾讯云先配 API 子域、独立 HTTPS 证书与 `APP_ORIGIN=https://api.memora.jyonn.space`。使用同一正式库和发行阶段，原站仍保留时不启动第二个写实例。首次放行仍须通过实际发信、备份恢复和 [上线验收](launch.md)。友间使用新的精确回调 `https://api.memora.jyonn.space/auth/frienden/callback`，不能借用其他产品客户端。
2. 确认 GitHub 目标仓库、账号和 Pages 权限。在仓库 Pages 选择 GitHub Actions；在 `main` 手动运行 `Publish Memora public pages`。只发布生成目录，不发布工作区。先按 GitHub 指引验证域名并绑定 `memora.jyonn.space`，再将 DNSPod 原主域 A 记录替换成指向该账号 Pages 默认域的 CNAME；不要指向猜测的账号或仓库名。`api.memora` 的 A 记录与 Pages CNAME 分开配置。
3. 从站外分别验收两个 HTTPS 域名，再通过官网完成创建、走邀请进入和撤销。不在迁移期间启用旧链接自动转发。需要兼容已经发出的旧主域链接时，先验证跳转默认不泄露邀请码、不扩大访问权限。

参见 [GitHub Pages 自定义域名](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) 和 [GitHub Actions 发布来源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
