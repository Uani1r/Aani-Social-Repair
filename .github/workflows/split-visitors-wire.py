"""Wires the profile visitors feature into the shared files of its own branch.

Run by .github/workflows/split-profile-visitors.yml on a checkout of
origin/main with the feature files already taken from 5fa5022: it adds only
the visitors hunks to App.tsx, ProfilePage.tsx, ci.yml and package.json, so
the i18n and notification-banner work of PR 353 stays out of that branch.
"""
from pathlib import Path


def edit(path, old, new):
    file = Path(path)
    text = file.read_text(encoding='utf-8')
    if text.count(old) != 1:
        raise SystemExit(f'anchor not found exactly once in {path}: {old!r}')
    file.write_text(text.replace(old, new), encoding='utf-8')


def block(*lines):
    return '\n'.join(lines) + '\n'


app = 'artifacts/aani-social/src/App.tsx'
edit(app,
     "import ProfilePage from '@/pages/ProfilePage';\n",
     "import ProfilePage from '@/pages/ProfilePage';\n"
     "import ProfileVisitorsScreen from '@/features/profile-visitors/ProfileVisitorsScreen';\n")
edit(app,
     '              <Route path="/settings/qi-purchases"><QiPurchasesPage /></Route>\n',
     '              <Route path="/settings/qi-purchases"><QiPurchasesPage /></Route>\n'
     + block(
         '              {/* شاشة زوار الملف الكاملة: قبل /profile/:userId حتى لا تُطابق «visitors» كمعرّف حساب. */}',
         '              <Route path="/profile/visitors">',
         '                <ProfileVisitorsScreen key={user.id} currentUserId={user.id} />',
         '              </Route>',
     ))

profile = 'artifacts/aani-social/src/pages/ProfilePage.tsx'
edit(profile,
     "import { FINANCIAL_INVENTORY_PERMISSION } from '@/features/core-accounts/treasury-inventory';\n",
     "import { FINANCIAL_INVENTORY_PERMISSION } from '@/features/core-accounts/treasury-inventory';\n"
     "import { hasProfileVisitorsPermission, recordProfileVisit } from '@/features/profile-visitors/service';\n")
edit(profile,
     '    && financialInventoryAllowed;\n',
     '    && financialInventoryAllowed;\n\n'
     + block(
         '  // زر «زوار الملف»: لصاحب الحساب وحده، وبصلاحية خادمية مؤكدة profile.visitors.read.',
         '  // عند تعذر التحقق أو فشله يبقى مخفياً (fail-closed) والخادم يفرض الصلاحية أيضاً.',
         '  const [profileVisitorsAllowed, setProfileVisitorsAllowed] = useState(false);',
         '  useEffect(() => {',
         '    if (!own || !supabaseConfigured) {',
         '      setProfileVisitorsAllowed(false);',
         '      return;',
         '    }',
         '    let active = true;',
         '    void hasProfileVisitorsPermission().then(granted => {',
         '      if (active) setProfileVisitorsAllowed(granted === true);',
         '    }).catch(() => {',
         '      if (active) setProfileVisitorsAllowed(false);',
         '    });',
         '    return () => {',
         '      active = false;',
         '    };',
         '  }, [own, currentUserId]);',
     ))
edit(profile,
     '  const lastVerifiedRef = useRef<boolean | null>(',
     block(
         '  // تسجيل زيارة الملف بعد تأكيد تحميل ملف الشخص المقصود فقط (لا ملف ذاتي، ولا',
         '  // عند فشل التحميل أو حظر الطرف الآخر). مرة واحدة لكل (زائر، صاحب ملف) في الجلسة.',
         '  const recordedProfileVisitKeyRef = useRef<string | null>(null);',
         '  useEffect(() => {',
         '    if (!supabaseConfigured || own || !currentUserId || !activeUserId) return;',
         "    if (profileUnavailable || blockRelationship === 'blocked_by') return;",
         '    if (!person || person.id !== activeUserId) return;',
         '    const visitKey = `${currentUserId}:${activeUserId}`;',
         '    if (recordedProfileVisitKeyRef.current === visitKey) return;',
         '    recordedProfileVisitKeyRef.current = visitKey;',
         '    void recordProfileVisit(activeUserId).then(recorded => {',
         '      if (!recorded && recordedProfileVisitKeyRef.current === visitKey) {',
         '        recordedProfileVisitKeyRef.current = null;',
         '      }',
         '    });',
         '  }, [activeUserId, blockRelationship, currentUserId, own, person, profileUnavailable]);',
     )
     + '  const lastVerifiedRef = useRef<boolean | null>(')
edit(profile,
     '                  <button type="button" className="profile-settings-row profile-settings-link" onClick={startProfileEditing}>\n',
     block(
         '                  {own && profileVisitorsAllowed && (',
         '                    <Link',
         '                      href="/profile/visitors"',
         '                      onClick={closeSettingsOverlay}',
         '                      className="profile-settings-row profile-settings-link"',
         '                      data-testid="profile-visitors-entry"',
         '                    >',
         '                      <span className="flex items-center gap-2">',
         '                        <Eye size={18} aria-hidden="true" />',
         '                        <span>زوار الملف</span>',
         '                      </span>',
         '                      <ChevronLeft size={18} aria-hidden="true" />',
         '                    </Link>',
         '                  )}',
     )
     + '                  <button type="button" className="profile-settings-row profile-settings-link" onClick={startProfileEditing}>\n')

ci = '.github/workflows/ci.yml'
edit(ci,
     '      # إشعار الإدارة العام: وحدة مستقلة، تحقق النص، الإخفاء لكل مستخدم/إشعار،\n',
     block(
         '      # زوار الملف وروابط الملفات الشخصية في التعليقات والإعجابات: محلّل RPC',
         '      # fail-closed، منع تكرار الزوار، الترتيب والعرض المحلي، الصلاحية المستقلة',
         '      # (اختيارية ولا تفتح اللوحة)، وحراسة RLS في الترحيل، وربط الأزرار دون تداخل.',
         '      - name: Unit tests @workspace/aani-social (profile visitors and social profile links)',
         '        run: pnpm --filter @workspace/aani-social run test:profile-visitors',
         '',
     )
     + '      # إشعار الإدارة العام: وحدة مستقلة، تحقق النص، الإخفاء لكل مستخدم/إشعار،\n')
edit(ci,
     '  # منصة مكافأة الويب في جلسة المكافأة: الترحيل 20280112 يُطبَّق فعلياً على\n',
     block(
         '  # زوار الملف الشخصي (20280207000000) على PostgreSQL مؤقت: بيئة مصغّرة',
         '  # (auth + profiles + follows/follow_requests/user_blocks + بدائل الحظر والرؤية)،',
         '  # ثم ترحيلات RBAC وإدارة الصلاحيات الفعلية، ثم الترحيل مرتين (idempotency)،',
         '  # ثم الاختبار: RLS ومنع قراءة زوار الآخرين، منع الانتحال والزيارة الذاتية،',
         '  # upsert بلا تكرار وتحديث آخر وقت، احترام الحظر في الاتجاهين، المنح والسحب عبر',
         '  # نظام الصلاحيات القائم، وأن profile.visitors.read وحدها لا تفتح لوحة الإدارة.',
         '  # لا Supabase حقيقي ولا شبكة ولا إنتاج.',
         '  aani-profile-visitors-sql:',
         '    name: Profile visitors SQL and RLS',
         '    runs-on: ubuntu-latest',
         '    timeout-minutes: 20',
         '',
         '    services:',
         '      postgres:',
         '        image: postgres:17',
         '        env:',
         '          POSTGRES_PASSWORD: postgres',
         '          POSTGRES_DB: aani_profile_visitors_test',
         '        ports:',
         '          - 5432:5432',
         '        options: >-',
         '          --health-cmd pg_isready',
         '          --health-interval 10s',
         '          --health-timeout 5s',
         '          --health-retries 10',
         '',
         '    env:',
         '      PGHOST: 127.0.0.1',
         '      PGPORT: 5432',
         '      PGUSER: postgres',
         '      PGPASSWORD: postgres',
         '      PGDATABASE: aani_profile_visitors_test',
         '',
         '    steps:',
         '      - name: Checkout',
         '        uses: actions/checkout@v4',
         '',
         '      - name: Ensure psql',
         '        run: |',
         '          if ! command -v psql >/dev/null 2>&1; then',
         '            sudo apt-get update',
         '            sudo apt-get install -y postgresql-client',
         '          fi',
         '',
         '      - name: Build the reduced schema',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/tests/harness/aani_profile_visitors_schema.sql',
         '',
         '      - name: Apply the admin RBAC migration',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20271201000000_aani_admin_panel_rbac.sql',
         '',
         '      - name: Apply the admin actions and audit migration',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20271201000001_aani_admin_panel_actions.sql',
         '',
         '      - name: Apply the admin permission management migration',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20280102000000_aani_admin_permission_management.sql',
         '',
         '      - name: Apply the admin gifts grant delegation migration',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20280120000000_aani_admin_gifts_grant_delegation.sql',
         '',
         '      - name: Apply the profile visitors migration',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20280207000000_profile_visitors.sql',
         '',
         '      - name: Re-apply the profile visitors migration (idempotency)',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/migrations/20280207000000_profile_visitors.sql',
         '',
         '      - name: Assert visitors RLS, recording, blocking and permission grant/revoke',
         '        run: psql -v ON_ERROR_STOP=1 -f artifacts/aani-social/supabase/tests/aani_profile_visitors.test.sql',
         '',
     )
     + '  # منصة مكافأة الويب في جلسة المكافأة: الترحيل 20280112 يُطبَّق فعلياً على\n')
edit(ci,
     '      # الاسم الكامل في أنحاء التطبيق: اختبارات واجهة حقيقية تقيس ما يُعرض\n',
     block(
         '      # زوار الملف وروابط الملفات الشخصية: ظهور الزر فوق «تعديل الملف الشخصي»',
         '      # عند منح الصلاحية واختفاؤه دونها، الشاشة الكاملة (تاريخ محلي عربي وترتيب',
         '      # وتحميل بالصفحات بلا تكرار)، فتح الملف من الصورة/الاسم في التعليقات',
         '      # والردود والإعجابات، وزر المتابعة المستقل الذي لا يفتح الملف.',
         '      - name: Run the profile visitors and social profile links browser tests',
         '        working-directory: artifacts/aani-social',
         '        run: pnpm exec playwright test tests/browser/profile-visitors-and-social.spec.ts --project=chromium --project=webkit',
         '',
     )
     + '      # الاسم الكامل في أنحاء التطبيق: اختبارات واجهة حقيقية تقيس ما يُعرض\n')

pkg = 'artifacts/aani-social/package.json'
edit(pkg,
     '    "typecheck:edge": "tsc -p supabase/functions/tsconfig.json",\n',
     '    "typecheck:edge": "tsc -p supabase/functions/tsconfig.json",\n'
     '    "test:profile-visitors": "tsx --test ./src/features/profile-visitors/tests/profileVisitors.test.ts",\n')
