import React, { useEffect } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck,
  Database,
  FileCheck2,
  Lock,
  MessageSquareHeart,
  Phone,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';

interface PrivacyPolicyPageProps {
  academyName?: string;
  hasActiveSession?: boolean;
  onNavigateHome: () => void;
}

const LAST_UPDATED_LABEL = 'ديسمبر 2026';

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({
  academyName,
  hasActiveSession = false,
  onNavigateHome,
}) => {
  const displayAcademyName =
    academyName?.trim() || 'منصة مكتب الشيخ محمد عمارة السعدني لتحفيظ القرآن الكريم';

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `سياسة الخصوصية | ${displayAcademyName}`;
    return () => {
      document.title = previousTitle;
    };
  }, [displayAcademyName]);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden calm-ambient-bg text-slate-800 flex flex-col" dir="rtl">
      {/* Top Bar matching platform aesthetic */}
      <header className="w-full max-w-full sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
            className="flex items-center gap-2.5 min-w-0 group"
          >
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-emerald-200 bg-emerald-50 shadow-xs">
              <img
                src="/assets/aistudio/image_6d330e7c.png"
                alt="مكتب الشيخ محمد عمارة السعدني لتحفيظ القرآن الكريم"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate group-hover:text-[#0086BA] transition-colors">
                {displayAcademyName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                لتحفيظ القرآن الكريم ومتابعة الحلقات
              </div>
            </div>
          </a>

          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
            className="el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#00A8E8] to-[#0086BA] px-3.5 py-2 text-xs font-bold text-white shadow-[0_6px_16px_-4px_rgba(0,168,232,0.42)] transition hover:brightness-105 whitespace-normal sm:whitespace-nowrap shrink-0"
          >
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            <span>{hasActiveSession ? 'العودة إلى لوحة المنصة' : 'العودة لتسجيل الدخول'}</span>
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8 space-y-6">
        {/* Hero Card */}
        <section className="animate-fade-slide-up rounded-[28px] border border-slate-200/80 bg-white p-6 sm:p-8 shadow-[0_14px_48px_-12px_rgba(15,23,42,0.07)]">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-3 max-w-3xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0086BA]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>وثيقة الشفافية وحماية البيانات</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                سياسة الخصوصية
              </h1>
              <p className="text-sm sm:text-base leading-7 text-slate-600">
                توضح هذه السياسة كيفية جمع واستخدام وحماية البيانات الشخصية والتعليمية في{' '}
                <strong className="font-bold text-slate-800">{displayAcademyName}</strong>،
                سواء عند استخدام المنصة عبر متصفح الإنترنت أو تطبيق الهاتف والحاسوب، وتشرح حقوق
                الطلاب وأولياء الأمور والمعلمين في إدارة بياناتهم أو طلب حذفها.
              </p>
            </div>

            <div className="shrink-0 rounded-2xl border border-sky-100 bg-[#F4FAFD] px-4 py-3 text-right sm:min-w-[180px]">
              <div className="text-[11px] font-semibold text-slate-500">آخر تحديث للوثيقة</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 font-mono-num">
                {LAST_UPDATED_LABEL}
              </div>
              <div className="mt-1 text-[11px] text-[#0086BA] font-semibold">
                متاحة للجميع دون تسجيل دخول
              </div>
            </div>
          </div>

          {/* Quick Section Navigation */}
          <nav
            aria-label="فهرس أقسام سياسة الخصوصية"
            className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap gap-2"
          >
            {[
              { id: 'section-scope', label: '1. نطاق السياسة' },
              { id: 'section-data', label: '2. البيانات التي نجمعها' },
              { id: 'section-purposes', label: '3. أغراض الاستخدام' },
              { id: 'section-security', label: '4. حماية البيانات' },
              { id: 'section-parents', label: '5. خصوصية الطلاب وأولياء الأمور' },
              { id: 'section-deletion', label: '6. حذف الحساب والتواصل' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-[#00A8E8]/50 hover:bg-[#E1F4FD]/50 hover:text-[#0077A8] transition cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </nav>
        </section>

        {/* 1. Scope & Commitment */}
        <section
          id="section-scope"
          className="scroll-mt-24 rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-3"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E1F4FD] text-[#0086BA]">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              أولاً: مقدمة ونطاق السياسة
            </h2>
          </div>
          <p className="text-sm leading-7 text-slate-600">
            تلتزم إدارة {displayAcademyName} باحترام خصوصية جميع المنتسبين إليها من طلاب وأولياء
            أمور ومعلمين وإداريين. تُستخدم هذه المنصة حصرياً لإدارة العملية التعليمية والتربوية
            في حلقات تحفيظ القرآن الكريم ومتابعة الحضور والتسميع والتحفيز، ولا تهدف المنصة إطلاقاً
            إلى جمع البيانات لأغراض إعلانية أو تجارية.
          </p>
        </section>

        {/* 2. Data Collected */}
        <section
          id="section-data"
          className="scroll-mt-24 rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E1F4FD] text-[#0086BA]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                ثانياً: البيانات التي تجمعها المنصة
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                نقتصر على جمع البيانات اللازمة لتشغيل الحلقات التعليمية ومتابعة تقدم الطالب فقط.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <UserCheck className="h-4 w-4 text-[#0086BA] shrink-0" />
                <span>بيانات الحساب والتعريف الأساسية</span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm leading-6 text-slate-600 list-disc pr-5">
                <li>الاسم الكامل للطالب أو المعلم واسم المستخدم وكود التعريف الخاص داخل المكتب.</li>
                <li>العمر، والحلقة أو المجموعة الدراسية المنتمي إليها، ومستوى الحفظ أو حالة الختم.</li>
                <li>بيانات الاعتماد المشفرة (كلمة المرور) الخاصة بتسجيل الدخول.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Phone className="h-4 w-4 text-[#0086BA] shrink-0" />
                <span>بيانات التواصل وربط ولي الأمر</span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm leading-6 text-slate-600 list-disc pr-5">
                <li>رقم الهاتف أو رقم هاتف ولي الأمر للتواصل الإداري واستعادة الحساب ومتابعة الغياب.</li>
                <li>
                  معرّف ربط تليجرام الاختياري (عند موافقة المستخدم أو ولي الأمر على تفعيله) لإرسال
                  تقارير الحفظ الأسبوعية وتنبيهات الغياب.
                </li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <BookOpen className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>سجلات الحفظ والتسميع والحضور</span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm leading-6 text-slate-600 list-disc pr-5">
                <li>سجلات الحفظ اليومي (اللوح، الماضي القريب، الماضي البعيد، ومستوى الإتقان).</li>
                <li>سجلات الحضور والغياب والتأخير في الحلقات وملاحظات المعلم أو الشيخ.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Award className="h-4 w-4 text-amber-600 shrink-0" />
                <span>النقاط والمكافآت والبيانات التقنية</span>
              </div>
              <ul className="space-y-1.5 text-xs sm:text-sm leading-6 text-slate-600 list-disc pr-5">
                <li>سجل النقاط المكتسبة أو المخصومة، وطلبات الجوائز، والمشاركات في التحديات التحفيزية.</li>
                <li>
                  تذاكر الدعم الفني الداخلي ومشاركات جروب المنصة، بالإضافة إلى معرّف جلسة تقني
                  محفوظ على الجهاز لتسهيل التبديل السريع بين حسابات الأسرة دون إعادة إدخال البيانات في كل مرة.
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* 3. Purposes of Use */}
        <section
          id="section-purposes"
          className="scroll-mt-24 rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CalendarCheck className="h-5 w-5" />
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              ثالثاً: أغراض استخدام البيانات
            </h2>
          </div>

          <p className="text-sm leading-7 text-slate-600">
            تُعالج البيانات المجمعة داخل المنصة للأغراض التعليمية والإدارية المشروعة التالية فقط:
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                title: 'إدارة الحلقات وتنظيم القوائم',
                desc: 'تسكين الطلاب في المجموعات المناسبة، وتوزيع المهام الإشرافية على المعلمين.',
              },
              {
                title: 'متابعة التقدم في الحفظ والحضور',
                desc: 'توثيق مقدار الحفظ والمراجعة يومياً، ورصد الالتزام بالحضور وتقديم تقييمات دقيقة.',
              },
              {
                title: 'التحفيز ونظام النقاط والجوائز',
                desc: 'احتساب رصيد النقاط بشفافية، وإدارة لوحة الشرف والتحديات القرآنية وطلبات المكافآت.',
              },
              {
                title: 'التواصل مع أولياء الأمور والدعم',
                desc: 'إرسال تقارير المتابعة وتنبيهات الغياب عند التفعيل، والرد على استفسارات الدعم الفني.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200/75 bg-[#F8FCFE] p-4 space-y-1"
              >
                <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                <p className="text-xs sm:text-sm leading-6 text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Data Security & Protection */}
        <section
          id="section-security"
          className="scroll-mt-24 rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E1F4FD] text-[#0086BA]">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              رابعاً: حماية البيانات وأمن المعلومات
            </h2>
          </div>

          <ul className="space-y-2.5 text-sm leading-7 text-slate-600 list-disc pr-5">
            <li>
              <strong className="font-bold text-slate-800">تشفير كلمات المرور والجلسات:</strong>{' '}
              لا تُخزّن كلمات المرور بصيغة نصية مكشوفة، بل تُحفظ باستخدام خوارزميات تجزئة آمنة، مع
              اعتماد رموز جلسة موثقة للتحقق من هوية المستخدم.
            </li>
            <li>
              <strong className="font-bold text-slate-800">تقييد الصلاحيات حسب الدور:</strong>{' '}
              يُفصل الوصول إلى البيانات بين الطالب والمعلم والشيخ المشرف وفريق الدعم الفني بحيث لا
              يطلع كل طرف إلا على ما يلزم لأداء دوره التربوي أو الإداري.
            </li>
            <li>
              <strong className="font-bold text-slate-800">عدم البيع أو المشاركة التجارية:</strong>{' '}
              لا تقوم المنصة ببيع بيانات المستخدمين أو تأجيرها أو مشاركتها مع أي شركات إعلانية أو
              وسطاء بيانات خارجيين تحت أي ظرف.
            </li>
            <li>
              <strong className="font-bold text-slate-800">النقل الآمن:</strong>{' '}
              تتم الاتصالات بين جهاز المستخدم وخوادم المنصة وقاعدة البيانات عبر قنوات مشفرة
              لحماية المعلومات من الاعتراض أو التلاعب.
            </li>
          </ul>
        </section>

        {/* 5. Children & Guardians */}
        <section
          id="section-parents"
          className="scroll-mt-24 rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-3"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Users className="h-5 w-5" />
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              خامساً: خصوصية الطلاب وولاية ولي الأمر
            </h2>
          </div>
          <p className="text-sm leading-7 text-slate-600">
            نظراً لأن المنصة تخدم طلاب تحفيظ القرآن الكريم من مختلف الأعمار، يتم تسجيل حسابات الطلاب
            القُصّر ومتابعة تقاريرهم بإشراف المكتب وبتنسيق مع ولي الأمر عبر رقم الهاتف المعتمد. لا
            تُعرض أرقام هواتف الطلاب أو بياناتهم الحساسة للعامة أو لباقي الطلاب، ويقتصر ظهور
            الأسماء في لوحة الشرف على الاسم ومؤشرات الإنجاز التحفيزية داخل المجتمع التعليمي للمنصة.
            كما يحق لولي الأمر في أي وقت مراجعة بيانات ابنه أو طلب تصحيحها أو حذفها.
          </p>
        </section>

        {/* 6. Account & Data Deletion + Contact Admin */}
        <section
          id="section-deletion"
          className="scroll-mt-24 rounded-[24px] border border-sky-200/90 bg-white p-6 sm:p-7 shadow-[0_10px_30px_-14px_rgba(0,134,186,0.18)] space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                سادساً: طلب حذف الحساب والبيانات والتواصل مع الإدارة
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                نضمن حق كل طالب وولي أمر ومعلم في تعديل بياناته أو طلب حذف حسابه بالكامل.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-[#F8FCFE] p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              خطوات طلب حذف الحساب أو مسح البيانات:
            </h3>
            <ol className="space-y-2 text-sm leading-7 text-slate-700 list-decimal pr-5">
              <li>
                <strong className="font-bold text-slate-900">تقديم الطلب عبر أحد القنوات المعتمدة:</strong>{' '}
                يمكن للطالب أو ولي أمره التوجه مباشرة إلى إدارة مكتب الشيخ محمد عمارة السعدني
                لتحفيظ القرآن الكريم، أو التواصل مع فضيلة الشيخ / مشرف الحلقة، أو فتح تذكرة عبر{' '}
                <strong className="font-semibold text-slate-900">نظام الدعم الفني الداخلي</strong>{' '}
                داخل المنصة، أو إرسال رسالة عبر{' '}
                <strong className="font-semibold text-slate-900">قناة/بوت تليجرام المكتب</strong>{' '}
                المربوط بحساب ولي الأمر.
              </li>
              <li>
                <strong className="font-bold text-slate-900">تأكيد الهوية والملكية:</strong>{' '}
                يُرجى تزويد الإدارة بالاسم الكامل المسجل، ورقم الهاتف المرتبط بالحساب أو كود الطالب،
                وذلك للتحقق من صفة مقدم الطلب وحماية الحسابات من أي طلبات غير مخولة.
              </li>
              <li>
                <strong className="font-bold text-slate-900">تنفيذ الحذف والمدة الزمنية:</strong>{' '}
                تتم مراجعة الطلب وتنفيذ حذف الحساب وسجلات الحفظ والحضور والنقاط المرتبطة به
                نهائياً خلال مدة أقصاها <strong className="font-mono-num">7</strong> أيام عمل من
                تاريخ التحقق من الهوية، ما لم يوجد التزام إداري مؤقت لتسليم جائزة مستحقة قيد التنفيذ.
              </li>
            </ol>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 flex items-start gap-3">
            <MessageSquareHeart className="h-5 w-5 text-[#0086BA] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs sm:text-sm leading-6 text-slate-600">
              <div className="font-extrabold text-slate-900">إزالة الحساب المحفوظ من جهازك فوراً:</div>
              <p>
                إذا كنت قد سجّلت الدخول سابقاً في قائمة «الحسابات المحفوظة على هذا الجهاز»، يمكنك
                إزالة الحساب من ذاكرة متصفحك أو تطبيقك فوراً في أي وقت بالضغط على أيقونة سلة المهملات
                بجانب اسم الحساب في صفحة تسجيل الدخول. ولأي استفسار عن الخصوصية أو حقوق البيانات،
                تستقبل إدارة المكتب طلباتكم يومياً عبر الحلقات المباشرة وقسم الدعم الفني داخل المنصة.
              </p>
            </div>
          </div>
        </section>

        {/* 7. Policy Updates */}
        <section className="rounded-[24px] border border-slate-200/80 bg-white p-6 sm:p-7 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)] space-y-2.5">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            سابعاً: التعديلات على سياسة الخصوصية
          </h2>
          <p className="text-sm leading-7 text-slate-600">
            قد نقوم بتحديث بنود سياسة الخصوصية هذه عند إضافة مزايا تعليمية جديدة أو لتحسين معايير
            الحماية والشفافية. سيتم نشر أي تحديث مباشرة على هذه الصفحة على المسار{' '}
            <span className="font-mono-num text-xs font-semibold text-[#0086BA]" dir="ltr">
              /privacy-policy
            </span>{' '}
            مع تحديث تاريخ المراجعة في أعلى الصفحة.
          </p>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-200/70 bg-white/75">
        <div className="mx-auto flex max-w-5xl flex-col sm:flex-row items-center justify-between gap-3 px-4 py-5 sm:px-6 lg:px-8 text-xs text-slate-500">
          <p className="text-center sm:text-right font-medium text-slate-600">
            {displayAcademyName} — جميع الحقوق محفوظة لخدمة كتاب الله
          </p>
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
            className="font-bold text-[#0086BA] hover:text-[#006A94] hover:underline transition"
          >
            الانتقال إلى الصفحة الرئيسية للمنصة
          </a>
        </div>
      </footer>
    </div>
  );
};
