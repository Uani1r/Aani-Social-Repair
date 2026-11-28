# syntax=docker/dockerfile:1

############################
# Build stage — pnpm monorepo
############################
FROM node:22-slim AS build
WORKDIR /app

# pnpm is required: the workspace uses pnpm catalogs (catalog:) and a
# postinstall guard that rejects npm/yarn installs.
RUN npm install -g pnpm@10.33.3

COPY . .

# Build-time Supabase configuration. Vite inlines VITE_* values into the
# client bundle. Values are also committed in artifacts/aani-social/.env, so
# the build works even when these args are not provided; when they are
# provided they take precedence over the .env file.
ARG VITE_SUPABASE_URL=
ARG VITE_SUPABASE_ANON_KEY=
ARG VITE_SUPABASE_PUBLISHABLE_KEY=

# ImageKit signed-URL switches (booleans, not secrets: Vite inlines them into
# the client bundle). Default false, so a build without these args keeps the
# current public-URL behaviour. Render has to pass "true" explicitly for the
# front end to start requesting signatures.
ARG VITE_IMAGEKIT_SIGNED_URLS=false
ARG VITE_IMAGEKIT_PRIVATE_UPLOADS=false

# Public front-end build settings (NOT secrets: Vite inlines them into the
# client bundle, and both are meant to be readable in the browser).
#
#   * VITE_TURNSTILE_SITE_KEY — the Turnstile site key (public by design). With
#     no value the client loads no widget and tells the visitor that CAPTCHA is
#     not configured; it never pretends the check is live.
#   * VITE_AUTH_ALLOWED_ORIGINS — comma-separated extra origins allowed to
#     receive the OAuth return (the published origin is already allowed in
#     src/lib/oauthRedirect.ts).
#
# Render passes a service's environment variables as Docker build args of the
# same name, but only when the Dockerfile declares them. Without these two ARGs
# the values never reach the Vite build, so the published site would silently
# ship with no CAPTCHA and no extra allowed origin.
ARG VITE_TURNSTILE_SITE_KEY=
ARG VITE_AUTH_ALLOWED_ORIGINS=

# مفتاح أداة «فحص نظام الإشعارات» (قيمة منطقية عامة، لا سر: Vite يُحشىها في
# حزمة الواجهة). الافتراضي false: التطبيق لا يحمّل الوحدة ولا يشغّلها، فلا فحص
# ولا كتابة تشخيصية. وهذا لا يمنع البناء من إنشاء ملفها المنفصل
# (NotificationDiagnosticsPage، نحو 79 KB): التعطيل يمنع التحميل والتشغيل لا
# التضمين. العلم ليس وسيلة حماية؛ الحماية هي تحقق صلاحية المسؤول في الخادم.
ARG VITE_AANI_NOTIFICATION_DIAGNOSTICS=false

# إعدادات Firebase العامة لتطبيق الويب (ليست أسراراً: كلها تُحشى في حزمة
# الواجهة ويقرأها المتصفح). Render يمرّر متغيرات الخدمة كـbuild args إلى
# Docker، لكنها لا تصل إلى Vite ما لم يعرّف Dockerfile لها ARG ويمرّرها في
# ENV. بلا هذه الستة يُبنى الموقع بلا إعداد Firebase، فتظهر رسالة «إعداد
# Firebase ناقص» ولا يصدر رمز FCM ولا يعمل Web Push.
#
# بلا قيمة افتراضية عمداً: القيمة تأتي من لوحة Render وحدها، ولا تُخترع هنا،
# ولا يُعاد استخدام مشروع Firebase القديم ani1-20bed (مرفوض في كود العميل).
ARG VITE_FIREBASE_API_KEY=
ARG VITE_FIREBASE_AUTH_DOMAIN=
ARG VITE_FIREBASE_PROJECT_ID=
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=
ARG VITE_FIREBASE_APP_ID=
ARG VITE_FIREBASE_VAPID_KEY=

ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    VITE_IMAGEKIT_SIGNED_URLS=$VITE_IMAGEKIT_SIGNED_URLS \
    VITE_IMAGEKIT_PRIVATE_UPLOADS=$VITE_IMAGEKIT_PRIVATE_UPLOADS \
    VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY \
    VITE_AUTH_ALLOWED_ORIGINS=$VITE_AUTH_ALLOWED_ORIGINS \
    VITE_AANI_NOTIFICATION_DIAGNOSTICS=$VITE_AANI_NOTIFICATION_DIAGNOSTICS \
    VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID \
    VITE_FIREBASE_VAPID_KEY=$VITE_FIREBASE_VAPID_KEY \
    NODE_ENV=production \
    CI=true

RUN pnpm install --frozen-lockfile --config.confirmModulesPurge=false
RUN pnpm --filter @workspace/aani-social run build
RUN pnpm --filter @workspace/api-server run build

############################
# Runtime stage — API, FFmpeg and static SPA
############################
FROM node:22-slim AS runtime
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=8080

COPY --from=build /app/artifacts/api-server/dist ./dist
COPY --from=build /app/artifacts/aani-social/dist/public ./dist/public

EXPOSE 8080

CMD ["node", "--enable-source-maps", "dist/index.mjs"]
