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

## فهرست مطالب

- [چرا این پروژه ساخته شد](#چرا-این-پروژه-ساخته-شد)
- [ابزارها](#ابزارها)
  - [get\_authenticated\_user](#get_authenticated_user)
  - [create\_repository](#create_repository)
  - [commit\_files](#commit_files)
  - [create\_release](#create_release)
  - [delete\_repository](#delete_repository)
- [نصب](#نصب)
  - [پیش‌نیازها](#پیش‌نیازها)
  - [کلون و نصب وابستگی‌ها](#کلون-و-نصب-وابستگی‌ها)
  - [پیکربندی توکن](#پیکربندی-توکن)
- [استفاده](#استفاده)
  - [اجرای مستقیم](#اجرای-مستقیم)
  - [ثبت در Claude Code](#ثبت-در-claude-code)
  - [ثبت در Claude Desktop](#ثبت-در-claude-desktop-یا-هر-کلاینت-سازگار-با-mcp)
  - [مثال یک جریان کاری](#مثال-یک-جریان-کاری)
- [نکات امنیتی](#نکات-امنیتی)
- [مشارکت](#مشارکت)
- [مجوز](#مجوز)

## چرا این پروژه ساخته شد

بیشتر ابزارهای اتصال MCP به گیت‌هاب یا به یک ابزار کامل git محلی نیاز دارند، یا
به Docker، یا به یک endpoint میزبانی‌شده که پشت اشتراک Copilot قفل شده است.
`github-mcp-lite` برای مواقعی است که فقط می‌خواهید یک دستیار هوش مصنوعی بتواند:

- یک مخزن جدید بسازد،
- مجموعه‌ای از فایل‌ها را در یک کامیت به آن پوش کند، و
- یک ریلیز تگ بزند،

بدون هیچ چیز اضافه‌ای، فقط با توکنی که از قبل دارید.

## ابزارها

<div dir="ltr">

| ابزار | توضیح | مخرب؟ |
| --- | --- | --- |
| `get_authenticated_user` | نام کاربری/پروفایل حساب متعلق به توکن پیکربندی‌شده را برمی‌گرداند. | خیر |
| `create_repository` | مخزنی متعلق به کاربر احراز هویت‌شده می‌سازد. با یک README مقداردهی اولیه می‌شود تا بلافاصله یک شاخه پیش‌فرض وجود داشته باشد. | خیر |
| `commit_files` | یک یا چند فایل متنی را در یک کامیت واحد ایجاد یا به‌روزرسانی می‌کند. | بله (محتوای فایل را بازنویسی می‌کند) |
| `create_release` | یک ریلیز تگ‌شده در گیت‌هاب منتشر می‌کند. | خیر |
| `delete_repository` | یک مخزن را برای همیشه حذف می‌کند. نیاز به scope توکن `delete_repo` دارد. | **بله، غیرقابل‌بازگشت** |

</div>

هر ابزار با متادیتای `readOnlyHint` / `destructiveHint` / `openWorldHint`
حاشیه‌نویسی شده است تا کلاینت‌های MCP بتوانند تأییدیه‌های مناسب را نمایش دهند.

### `get_authenticated_user`

بدون ورودی. `{ login, html_url, name }` مربوط به مالک توکن را برمی‌گرداند.

### `create_repository`

<div dir="ltr">

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `name` | string | بله | نام مخزن |
| `description` | string | خیر | توضیح مخزن |
| `private` | boolean | خیر | پیش‌فرض `false` (عمومی) |

</div>

خروجی: `{ full_name, html_url, clone_url, default_branch }`.

### `commit_files`

<div dir="ltr">

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |
| `branch` | string | خیر | پیش‌فرض شاخه پیش‌فرض مخزن است |
| `message` | string | بله | پیام کامیت |
| `files` | آرایه‌ای از `{ path, content }` | بله | فقط محتوای متنی UTF-8؛ حداقل یک فایل |

</div>

این ابزار به‌صورت داخلی blobها، یک tree و یک کامیت را از طریق Git Data API
می‌سازد، سپس ref شاخه را fast-forward می‌کند — پس یک کامیت واقعی است، نه یک
کامیت به ازای هر فایل. خروجی: `{ commit_sha, html_url, files_changed }`.

### `create_release`

<div dir="ltr">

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

</div>

خروجی: `{ html_url, id, tag_name }`.

### `delete_repository`

<div dir="ltr">

| پارامتر | نوع | الزامی | توضیحات |
| --- | --- | --- | --- |
| `owner` | string | بله | مالک مخزن |
| `repo` | string | بله | نام مخزن |

</div>

مخزن را برای همیشه حذف می‌کند. خروجی: `{ deleted: true, full_name }`.
نیاز به یک PAT کلاسیک با scope `delete_repo` دارد — توکن‌های fine-grained
معمولاً نمی‌توانند مخزن حذف کنند.

## نصب

### پیش‌نیازها

- [Node.js](https://nodejs.org/) نسخه ۱۸ به بالا (برای پشتیبانی بومی `fetch`)
- یک [Personal Access Token](https://github.com/settings/tokens) گیت‌هاب با
  scope مربوط به `repo` (اگر می‌خواهید از `delete_repository` استفاده کنید،
  `delete_repo` را هم اضافه کنید)

> **نکته:** ساخت مخزن به‌صورت قابل‌اعتماد توسط توکن‌های fine-grained پشتیبانی
> نمی‌شود، پس یک توکن **کلاسیک** توصیه می‌شود.

### کلون و نصب وابستگی‌ها

<div dir="ltr">

```bash
git clone https://github.com/MatinMHF/github-mcp-lite.git
cd github-mcp-lite
npm install
```

</div>

### پیکربندی توکن

سرور توکن را از `GITHUB_PERSONAL_ACCESS_TOKEN` یا `GITHUB_TOKEN` در محیط خود
می‌خواند. پیش از اجرا یکی از این‌ها را تنظیم کنید — اگر هیچ‌کدام موجود نباشد،
فرآیند بلافاصله با خطا خارج می‌شود.

## استفاده

### اجرای مستقیم

<div dir="ltr">

```bash
GITHUB_PERSONAL_ACCESS_TOKEN=ghp_xxx node index.js
```

</div>

سرور از طریق stdio ارتباط برقرار می‌کند، پس باید توسط یک کلاینت MCP (مثل
Claude Code یا Claude Desktop) اجرا شود، نه به‌صورت تعاملی و مستقل.

### ثبت در Claude Code

<div dir="ltr">

```bash
claude mcp add github-lite -s user -e GITHUB_PERSONAL_ACCESS_TOKEN=<your_token> -- node /path/to/index.js
```

</div>

در PowerShell ویندوز، جداکننده `--` را با کوتیشن `"--"` بنویسید — PowerShell
یک `--` بدون کوتیشن را قبل از رسیدن به آرگومان‌های اسکریپت به‌طور خاموش حذف
می‌کند که باعث خرابی تجزیه آرگومان‌ها می‌شود:

<div dir="ltr">

```powershell
claude mcp add github-lite -s user -e GITHUB_PERSONAL_ACCESS_TOKEN=<your_token> "--" node "C:/path/to/index.js"
```

</div>

### ثبت در Claude Desktop (یا هر کلاینت سازگار با MCP)

یک ورودی به تنظیمات سرور MCP کلاینت خود اضافه کنید (مثلاً
`claude_desktop_config.json`):

<div dir="ltr">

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

</div>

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
- `commit_files` و `delete_repository` در حاشیه‌نویسی ابزارهای خود
  `destructiveHint: true` دارند — کلاینت‌های MCP خوش‌رفتار باید پیش از
  فراخوانی آن‌ها تأییدیه بگیرند.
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
