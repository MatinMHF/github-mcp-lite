<p align="center">
  <a href="README.md">English</a> | <b>فارسی</b>
</p>

<div dir="rtl">

# github-mcp-lite

یک سرور مینیمال [MCP](https://modelcontextprotocol.io) (پروتکل Model Context) برای ساخت
مخزن‌های گیت‌هاب، کامیت کردن فایل‌ها و انتشار ریلیزها، فقط با استفاده از یک
Personal Access Token (PAT) ساده.

نیازی به Docker، نصب Git روی سیستم، یا اشتراک GitHub Copilot نیست — برخلاف
[سرور میزبانی‌شده `api.githubcopilot.com/mcp/`](https://github.com/github/github-mcp-server)
که دسترسی را مشروط به داشتن اشتراک Copilot می‌کند. این سرور مستقیماً با
REST API معمولی گیت‌هاب (`api.github.com`) از طریق `fetch` ساده صحبت می‌کند، پس
یک فایل تک و کم‌وابستگی است که می‌توانید در چند دقیقه از اول تا آخر بخوانید.

## چرا این پروژه ساخته شد

بیشتر ابزارهای اتصال MCP به گیت‌هاب یا به یک ابزار کامل git محلی نیاز دارند، یا
به Docker، یا به یک endpoint میزبانی‌شده که پشت اشتراک Copilot قفل شده است.
`github-mcp-lite` برای مواقعی است که فقط می‌خواهید یک دستیار هوش مصنوعی بتواند:

- یک مخزن جدید بسازد،
- مجموعه‌ای از فایل‌ها را در یک کامیت به آن پوش کند، و
- یک ریلیز تگ بزند،

بدون هیچ چیز اضافه‌ای، فقط با توکنی که از قبل دارید.

## ابزارها

| ابزار | توضیح | مخرب؟ |
| --- | --- | --- |
| `get_authenticated_user` | نام کاربری/پروفایل حساب متعلق به توکن پیکربندی‌شده را برمی‌گرداند. | خیر |
| `list_repositories` | مخزن‌هایی را که توکن می‌بیند، به ترتیب آخرین به‌روزرسانی فهرست می‌کند. | خیر |
| `create_repository` | مخزنی متعلق به کاربر احراز هویت‌شده می‌سازد. با یک README مقداردهی اولیه می‌شود تا بلافاصله یک شاخه پیش‌فرض وجود داشته باشد. | خیر |
| `commit_files` | یک یا چند فایل متنی را در یک کامیت واحد ایجاد یا به‌روزرسانی می‌کند. | بله (محتوای فایل را بازنویسی می‌کند) |
| `commit_directory` | یک پوشه محلی را کامل در یک کامیت آپلود می‌کند. فایل‌های باینری را پشتیبانی می‌کند و داخل یک git work tree به `.gitignore` احترام می‌گذارد. | بله (محتوای فایل را بازنویسی می‌کند) |
| `create_release` | یک ریلیز تگ‌شده در گیت‌هاب منتشر می‌کند. | خیر |
| `delete_repository` | یک مخزن را برای همیشه حذف می‌کند. نیاز به scope توکن `delete_repo` دارد. | **بله، غیرقابل‌بازگشت** |
| `github_request` | فراخوانی احراز هویت‌شده به هر مسیر `api.github.com` با هر متد. | **بله — با تمام اختیارات توکن** |

هر ابزار با متادیتای `readOnlyHint` / `destructiveHint` / `openWorldHint`
حاشیه‌نویسی شده است تا کلاینت‌های MCP بتوانند تأییدیه‌های مناسب را نمایش دهند.

### `get_authenticated_user`

بدون ورودی. `{ login, html_url, name }` مربوط به مالک توکن را برمی‌گرداند.

### `list_repositories`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `affiliation` | string | خیر | جداشده با کاما: `owner`، `collaborator`، `organization_member`. پیش‌فرض هر سه |
| `visibility` | `all` \| `public` \| `private` | خیر | پیش‌فرض `all` |
| `per_page` | number | خیر | بین ۱ تا ۱۰۰، پیش‌فرض `100` |
| `page` | number | خیر | پیش‌فرض `1` |

پوششی روی `GET /user/repos`، مرتب‌شده بر اساس آخرین به‌روزرسانی. آرایه‌ای از
`{ full_name, private, language, updated_at, html_url }` برمی‌گرداند. نتایج
صفحه‌بندی می‌شوند — اگر یک صفحه کامل برگشت، باید صفحه بعد را هم بخواهید.

### `create_repository`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `name` | string | بله | نام مخزن |
| `description` | string | خیر | توضیح مخزن |
| `private` | boolean | خیر | پیش‌فرض `false` (عمومی) |

خروجی: `{ full_name, html_url, clone_url, default_branch }`.

### `commit_files`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |
| `branch` | string | خیر | پیش‌فرض شاخه پیش‌فرض مخزن است |
| `message` | string | بله | پیام کامیت |
| `files` | آرایه‌ای از `{ path, content }` | بله | فقط محتوای متنی UTF-8؛ حداقل یک فایل |

این ابزار به‌صورت داخلی blobها، یک tree و یک کامیت را از طریق Git Data API
می‌سازد، سپس ref شاخه را fast-forward می‌کند — پس یک کامیت واقعی است، نه یک
کامیت به ازای هر فایل. خروجی: `{ commit_sha, html_url, files_changed }`.

### `commit_directory`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |
| `directory` | string | بله | مسیر مطلق پوشه محلی برای آپلود |
| `branch` | string | خیر | پیش‌فرض شاخه پیش‌فرض مخزن است |
| `message` | string | بله | پیام کامیت |
| `exclude` | آرایه‌ای از string | خیر | زیررشته‌های مسیر برای رد کردن، مثلاً `['.env', 'secrets/']` |

وقتی می‌خواهید یک پروژه کامل را پوش کنید، به‌جای `commit_files` از این استفاده
کنید. داخل یک git work tree به `git ls-files` واگذار می‌کند تا `.gitignore`
رعایت شود؛ در غیر این صورت پوشه را پیمایش می‌کند و موارد همیشگی
(`node_modules`، `.git`، `dist`، `build`، `.next`، `coverage`) را حذف می‌کند.
فایل‌های باینری تشخیص داده و به‌صورت blob آپلود می‌شوند؛ فایل‌های متنی مستقیماً
داخل tree قرار می‌گیرند و tree به‌صورت تکه‌تکه ساخته می‌شود تا یک پروژه بزرگ هم
با تعداد کمی رفت‌وبرگشت آپلود شود. خروجی:
`{ commit_sha, html_url, files_uploaded, skipped }`.

> **نکته:** این ابزار روی tree موجود ادغام می‌شود — فایل‌ها را اضافه و
> به‌روزرسانی می‌کند ولی هرگز حذف نمی‌کند. فایلی که به‌صورت محلی پاک شده باشد
> همچنان روی گیت‌هاب باقی می‌ماند.

### `create_release`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |
| `tag_name` | string | بله | مثلاً `v1.0.0` |
| `name` | string | خیر | عنوان ریلیز |
| `body` | string | خیر | یادداشت‌های ریلیز (Markdown) |
| `target_commitish` | string | خیر | شاخه یا SHA کامیت برای تگ زدن؛ پیش‌فرض شاخه پیش‌فرض است |
| `draft` | boolean | خیر | پیش‌فرض `false` |
| `prerelease` | boolean | خیر | پیش‌فرض `false` |

خروجی: `{ html_url, id, tag_name }`.

### `delete_repository`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |

مخزن را برای همیشه حذف می‌کند. خروجی: `{ deleted: true, full_name }`.
نیاز به یک PAT کلاسیک با scope `delete_repo` دارد — توکن‌های fine-grained
معمولاً نمی‌توانند مخزن حذف کنند.

### `github_request`

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `path` | string | بله | مسیر API که با `/` شروع می‌شود، همراه با query string |
| `method` | `GET` \| `POST` \| `PATCH` \| `PUT` \| `DELETE` | خیر | پیش‌فرض `GET` |
| `body` | object | خیر | بدنه JSON برای `POST` / `PATCH` / `PUT` |

یک راه فرار برای هر چیزی که ابزارهای اختصاصی پوشش نمی‌دهند: هشدارهای code
scanning و secret scanning، دیپلویمنت‌ها، وضعیت کامیت‌ها، دعوت‌نامه‌های مخزن،
ایشوها، پول‌ریکوئست‌ها، سازمان‌ها و gistها. مقدار `path` هر چیزی است که بعد از
`https://api.github.com` می‌آید، مثلاً `/repos/OWNER/REPO/code-scanning/alerts`.
پاسخ JSON تجزیه‌شده را برمی‌گرداند.

یک ابزار عمومی به‌جای یک پوشش برای هر endpoint یعنی سرور هرگز از توکن شما عقب
نمی‌ماند — هر scope که بعداً اضافه کنید بدون تغییر کد قابل دسترسی است.

> **هشدار:** این ابزار تمام اختیارات توکن را دارد، از جمله `DELETE` روی هر
> منبعی که توکن به آن دسترسی دارد. با `destructiveHint: true` حاشیه‌نویسی شده
> است. اگر این گستردگی را می‌خواهید ولی ریسکش را نه، در `index.js` مقادیر مجاز
> `method` را به `GET` محدود کنید تا به یک پنجره فقط‌خواندنی روی همه scopeها
> تبدیل شود.

مسیرها اعتبارسنجی می‌شوند تا حتماً با یک `/` تکی شروع شوند، بنابراین URLهای
مطلق (`https://…`) و مسیرهای protocol-relative (`//…`) رد می‌شوند — بدون این
بررسی، یک مسیر دستکاری‌شده می‌توانست توکن شما را به میزبان دیگری بفرستد.
`test.js` همین را پوشش می‌دهد؛ با `node test.js` اجرایش کنید.

## نصب

### پیش‌نیازها

- [Node.js](https://nodejs.org/) نسخه ۱۸ به بالا (برای پشتیبانی بومی `fetch`)
- یک [Personal Access Token](https://github.com/settings/tokens) گیت‌هاب با
  scope مربوط به `repo` (اگر می‌خواهید از `delete_repository` استفاده کنید،
  `delete_repo` را هم اضافه کنید)

> **نکته:** ساخت مخزن به‌صورت قابل‌اعتماد توسط توکن‌های fine-grained پشتیبانی
> نمی‌شود، پس یک توکن **کلاسیک** توصیه می‌شود.

### کلون و نصب وابستگی‌ها

```bash
git clone https://github.com/MatinMHF/github-mcp-lite.git
cd github-mcp-lite
npm install
```

### پیکربندی توکن

سرور توکن را از `GITHUB_PERSONAL_ACCESS_TOKEN` یا `GITHUB_TOKEN` در محیط خود
می‌خواند. پیش از اجرا یکی از این‌ها را تنظیم کنید — اگر هیچ‌کدام موجود نباشد،
فرآیند بلافاصله با خطا خارج می‌شود.

## استفاده

### اجرای مستقیم

```bash
GITHUB_PERSONAL_ACCESS_TOKEN=ghp_xxx node index.js
```

سرور از طریق stdio ارتباط برقرار می‌کند، پس باید توسط یک کلاینت MCP (مثل
Claude Code یا Claude Desktop) اجرا شود، نه به‌صورت تعاملی و مستقل.

### ثبت در Claude Code

```bash
claude mcp add github-lite -s user -e GITHUB_PERSONAL_ACCESS_TOKEN=<your_token> -- node /path/to/index.js
```

در PowerShell ویندوز، جداکننده `--` را با کوتیشن `"--"` بنویسید — PowerShell
یک `--` بدون کوتیشن را قبل از رسیدن به آرگومان‌های اسکریپت به‌طور خاموش حذف
می‌کند که باعث خرابی تجزیه آرگومان‌ها می‌شود:

```powershell
claude mcp add github-lite -s user -e GITHUB_PERSONAL_ACCESS_TOKEN=<your_token> "--" node "C:/path/to/index.js"
```

### ثبت در Claude Desktop (یا هر کلاینت سازگار با MCP)

یک ورودی به تنظیمات سرور MCP کلاینت خود اضافه کنید (مثلاً
`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "github-lite": {
      "command": "node",
      "args": ["C:/path/to/github-mcp-lite/index.js"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_xxx"
      }
    }
  }
}
```

### مثال یک جریان کاری

یک نشست معمول پس از ثبت سرور در کلاینت MCP شما:

1. **«من با چه حسابی احراز هویت شده‌ام؟»** → فراخوانی `get_authenticated_user`
2. **«یک مخزن عمومی به نام `my-project` بساز»** → فراخوانی `create_repository`
   (با یک README مقداردهی اولیه می‌شود تا شاخه پیش‌فرض وجود داشته باشد)
3. **«این فایل‌ها را در آن کامیت کن»** → فراخوانی `commit_files` با آرایه‌ای از
   ورودی‌های `{ path, content }`، نوشته‌شده در یک کامیت واحد
4. **«یک ریلیز v1.0.0 منتشر کن»** → فراخوانی `create_release`

## نکات امنیتی

- توکن یک‌بار در زمان شروع از محیط خوانده می‌شود و هرگز لاگ نمی‌شود.
- `commit_files`، `commit_directory`، `delete_repository` و `github_request` در
  حاشیه‌نویسی ابزارهای خود `destructiveHint: true` دارند — کلاینت‌های MCP
  خوش‌رفتار باید پیش از فراخوانی آن‌ها تأییدیه بگیرند.
- `github_request` گسترده‌ترین این‌هاست: به هر endpointی که توکن اجازه دارد، با
  هر متدی دسترسی دارد. در یک PAT کلاسیک، scope مربوط به `repo` زیرمجموعه‌هایش
  را هم می‌دهد — `repo:status`، `repo_deployment`، `public_repo`، `repo:invite`
  و `security_events` — که نمی‌توان جداگانه آن‌ها را برداشت. مورد آخر یعنی
  دسترسی خواندن *و نوشتن* به هشدارهای code scanning و secret scanning روی همه
  مخزن‌های شما. یک توکن fine-grained محدود به Contents، Administration و
  Metadata این را ندارد، به قیمت اینکه ساخت مخزن قابل‌اعتماد نیست.
- از آنجا که این سرور روی همه ابزارها `openWorldHint: true` دارد (تماس‌های
  شبکه واقعی با `api.github.com` برقرار می‌کند)، فقط با توکنی که scope آن به
  چیزی که واقعاً نیاز دارید محدود شده اجرا کنید.

## مشارکت

برای راهنمای مشارکت به [CONTRIBUTING.md](CONTRIBUTING.md) مراجعه کنید.
این پروژه از [آیین‌نامه رفتاری](CODE_OF_CONDUCT.md) پیروی می‌کند.
برای گزارش مسائل امنیتی، [SECURITY.md](SECURITY.md) را ببینید.

## مجوز

MIT

</div>
