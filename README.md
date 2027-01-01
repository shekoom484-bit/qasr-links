[![CI](https://github.com/shekoom484-bit/qasr-links/actions/workflows/ci.yml/badge.svg)](https://github.com/shekoom484-bit/qasr-links/actions/workflows/ci.yml)

# Qasr — short links with click analytics (Node.js + Docker)

**English summary:** A URL shortener with real analytics, built with Express 5 and SQLite (`node:sqlite`). Short codes are generated without ambiguous characters, redirects are 302 with `no-store` so clicks are actually counted, every click records its source host, device and bot flag, and the dashboard shows clicks per day, top sources and devices. Ships as a multi-stage Docker image running as a non-root user with a health check and a data volume, plus `docker compose`. 8 tests, an OpenAPI file, and health and readiness endpoints.

A live demo is not hosted: this needs a Node process and a database. The screenshots are of the app running locally with seeded data.

---

## نظرة عامة

**قصر** خدمة روابط قصيرة مع تحليلات. الجزء السهل فيها هو `res.redirect`. الجزء اللي بيتسأل عليه في المقابلة هو الباقي:

- **ليه 302 مش 301:** التحويل الدائم بيتخزن في المتصفح، فالنقرة الثانية مش بتوصل للسيرفر خالص، والتحليلات تبقى أرقام ناقصة من غير ما حد ياخد باله.
- **إزاي الكود بيتولد:** عشوائي من أبجدية من غير `0/O/1/l/I` عشان الكود يتقرأ ويتكتب من غير غلط، وفيه قيد `UNIQUE` على العمود و`retry` لو حصل تصادم.
- **إزاي النقرة بتتسجل:** مصدر الزيارة (host بس، مش الرابط كامل)، نوع الجهاز، وهل الزائر بوت ولا لأ، وبصمة IP مجزّأة (hash) مش الـ IP نفسه.
- **ليه في كاش:** مسار التحويل هو أكتر مسار بيتضرب، فالكود بيعدي على كاش LRU بصلاحية قصيرة، وبيتمسح منه أول ما الرابط يتعطّل.
- **إيه اللي بيخليها تشتغل في Docker:** صورة multi-stage، مستخدم غير root، فوليوم للداتا، healthcheck، وإغلاق نظيف عند `SIGTERM`.

## Screenshots

![Dashboard](docs/screenshots/dashboard.png)

الهاتف: <img src="docs/screenshots/dashboard-phone.png" alt="Dashboard on a phone" width="300">

## المكدس

- Node.js 22.5+ و Express 5
- SQLite عبر `node:sqlite` المدمجة، بدون native module
- واجهة عرض HTML/CSS/JS بدون build step
- Docker (multi-stage) و Docker Compose
- اختبارات `node:test` على سيرفر حقيقي

## التشغيل

محلياً:

```bash
git clone https://github.com/shekoom484-bit/qasr-links.git
cd qasr-links
npm install
npm run seed     # ٥ روابط و٢٤٩ نقرة موزعة على أسبوع
npm start        # http://localhost:3000
```

بـ Docker:

```bash
docker compose up --build
# أو
docker build -t qasr-links .
docker run -p 3000:3000 -v qasr-data:/app/data qasr-links
```

الصورة بتشغّل التطبيق بمستخدم `node` غير الجذر، والداتا في `/app/data` على فوليوم، والـ healthcheck بينده `/healthz` جوه الحاوية.

```bash
npm test
```

## الواجهة البرمجية

| الطريقة | المسار | الوظيفة |
| --- | --- | --- |
| `POST` | `/api/links` | `{url, slug?, expiresAt?}` ← كود ورابط قصير |
| `GET` | `/api/links` | كل الروابط مع عدد النقرات البشرية |
| `GET` | `/api/links/:code/stats` | النقرات حسب اليوم، المصادر، الأجهزة |
| `DELETE` | `/api/links/:code` | تعطيل رابط (وبيمسحه من الكاش) |
| `GET` | `/:code` | تحويل 302، أو 404، أو 410 لو منتهي |
| `GET` | `/healthz` | فحص حياة |
| `GET` | `/readyz` | جهوزية، بيتأكد من الداتابيز |
| `GET` | `/openapi.json` | وصف OpenAPI 3 |

## القرارات

1. **كود عشوائي مش تسلسلي.** التسلسل بيكشف عدد الروابط ويخلي الروابط قابلة للتخمين. العشوائي مع `UNIQUE` وإعادة محاولة أبسط وأأمن، والتكلفة إن فيه احتمال تصادم ضئيل جداً بيتم التعامل معاه.
2. **`Cache-Control: no-store` على التحويل.** لو خليت المتصفح يخزن الـ 302، النقرة مش بتوصل، والتحليل بيكذب. الدقة هنا أهم من توفير طلب واحد.
3. **الكاش في الذاكرة مع TTL وإبطال صريح.** مسار التحويل بيقرأ صف واحد من الداتابيز، والكاش بيقلل ده. لكن الكاش اللي مش بيتبطل بيعرض رابط متعطّل، فـ `DELETE` بيمسحه.
4. **بوتات مفصولة عن البشر.** زيارات جوجل والقوافل مش مستخدمين. الأعمدة كلها بتتخزن، والعدّ البشري بيستثنيها، والتقرير بيوري الاتنين بدل ما يخبّي الفرق.
5. **بصمة IP بدل الـ IP.** التحليل محتاج يعرف إن نقرتين من نفس المصدر، مش محتاج يعرف مين. `sha256(ip)` أول ١٦ حرف كفاية ومحترم للخصوصية.
6. **حد معدل لكل عميل.** منع إنشاء روابط بلا حدود، token bucket في الذاكرة. الحد الحقيقي: نسخة واحدة. مع أكثر من نسخة محتاج عدّاد مشترك (Redis) — مذكور صراحةً.
7. **فصل الحياة عن الجهوزية.** `/healthz` بيقول إن العملية شغالة، و`/readyz` بيقول إن الداتابيز مفتوحة. مدير الحاويات محتاج الاتنين، ومش نفس السؤال.
8. **إغلاق نظيف.** `SIGTERM` بيوقف قبول اتصالات جديدة، يستنى اللي شغال، يقفل الداتابيز، وبعد ١٠ ثواني يخرج بالعافية لو في اتصال معلّق.

## نموذج البيانات

```
links(id, code UNIQUE, url, active, created_at, expires_at)
clicks(id, link_id, ts, referer_host, device, is_bot, ip_hash)
  INDEX (link_id, ts)
```

## الاختبارات

```bash
npm test
```

٨ اختبارات ناجحة على سيرفر HTTP حقيقي:

- إنشاء رابط بيرجع كود، والتحويل بيرجع 302 للرابط الصحيح مع `no-store`.
- اسم مخصص مقبول، والمكرر والمحجوز (`api`) مرفوضين بـ 409.
- `javascript:` و`ftp:` ونص مش رابط: مرفوضين 422.
- كود غير معروف 404، منتهي 410، ومعطّل 404 حتى بعد ما كان متخزن في الكاش.
- النقرات متسجلة بالمصدر والجهاز، والبوتات مفصولة عن البشر.
- حد المعدل بيرجع 429 مع `Retry-After`.
- الأكواد المولدة مفيهاش الحروف المتشابهة.
- `/healthz` و`/readyz` بيردوا، و`readyz` بيتأكد من الداتابيز.

## Docker

```
Dockerfile            مرحلة deps ثم مرحلة runtime، مستخدم node، healthcheck، فوليوم
docker-compose.yml    الخدمة + فوليوم qasr-data
.dockerignore         منع نسخ node_modules والاختبارات والملفات المحلية داخل الصورة
```

التحقق اللي اتعمل: نفس خطوات الصورة (`npm ci --omit=dev`، ثم التشغيل بـ `NODE_ENV=production` مع `DB_PATH` في مجلد الداتا) اتنفذت محلياً، والتطبيق ردّ على `/healthz` و`/readyz`، وأنشأ رابط، وحوّل عليه 302.

## ما بُني بمساعدة الذكاء الاصطناعي، وما يجب أن تشرحه بنفسك

الذكاء الاصطناعي كتب معظم الكود الأولي: الـ schema، مسار التحويل، التحليلات، الواجهة، ملفات Docker، والاختبارات. ده مذكور صراحةً.

اللي لازم تشرحه بنفسك:

- ليه 302 مع `no-store`، وإيه اللي كان هيحصل للتحليلات لو كان 301.
- إزاي توليد الكود بيتعامل مع التصادم، وليه الأبجدية مستبعدة منها حروف معينة.
- ليه الكاش بيتبطل في `DELETE`، وإيه اللي بيحصل لو ما اتبطلش.
- الفرق بين `/healthz` و`/readyz`، ومين بيستخدم كل واحد.
- إيه اللي بيحصل للحاوية عند `SIGTERM`، وليه `USER node` مهم.
- حدود حد المعدل في الذاكرة، وإزاي تعملها مع أكثر من نسخة.

البيانات التجريبية (الروابط والنقرات) وهمية بالكامل.

## الترخيص

MIT — انظر [LICENSE](LICENSE).
