import { Link } from 'react-router-dom';
import { ScrollText } from 'lucide-react';
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from '../config/proPricingDisplay';
import {
  LEGAL_INLINE_LINK_CLASS,
  LegalDocShell,
  LegalEm,
  LegalPolicyCard,
  SupportMailLink,
} from '../components/legal/LegalDocPrimitives';

/** Terms revision date (YYYY-MM-DD) — keep in sync with App Store EULA URL disclosures. */
const EFFECTIVE_DATE = '2026-11-29';

const TERMS_TOC = [
  { id: 'terms-service', label: '服務條款' },
  { id: 'terms-health', label: '健康免責' },
  { id: 'terms-ip', label: '智慧財產' },
  { id: 'terms-subscription', label: '自動續訂' },
  { id: 'terms-contact', label: '聯絡方式' },
] as const;

/**
 * Public EULA / Terms of Use for App Store Guideline 3.1.2.
 * WHY share LegalDocShell with Privacy so legal surfaces stay visually and structurally synced.
 */
export function TermsPage() {
  return (
    <LegalDocShell
      kicker="法務合規 · 服務條款"
      title="使用者服務條款（EULA）"
      lead={
        <p>
          本頁為最強肉體 Ultimate Physique
          之使用者授權與服務條款，說明產品使用規則、健康與運動安全免責、智慧財產權，以及
          Pro 會員自動續訂與取消方式，以符合 App Store Guideline 3.1.2 要求。
        </p>
      }
      effectiveDate={EFFECTIVE_DATE}
      crossLink={
        <>
          隱私與資料處理請另見{' '}
          <Link to="/privacy" className={LEGAL_INLINE_LINK_CLASS}>
            隱私權政策與健康免責
          </Link>
          。
        </>
      }
      toc={TERMS_TOC}
      tocAriaLabel="服務條款章節導覽"
    >
      <LegalPolicyCard
        id="terms-service"
        kicker="授權與使用"
        title="使用者服務條款"
        icon={ScrollText}
      >
        <p>
          歡迎使用最強肉體 Ultimate Physique（下稱「本服務」或「本
          App」）。下載、安裝、登入或以其他方式使用本服務，即表示您已閱讀、理解並同意受本條款拘束。若您不同意，請勿使用本服務。
        </p>
        <p>
          本服務提供健身自我追蹤、體能量化評測、個人歷史紀錄、戰報匯出、整備工具，以及可選之雲端同步、全球／俱樂部天梯與進階
          AI 分析等連線功能。核心本機評測功能可在未訂閱狀態下使用；連線能力依產品分層（含創世早鳥席與
          Pro 訂閱）解鎖。
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <span className="text-fg">資格：</span>
            您須具備完全行為能力，或以監護人同意使用；並遵守所在地法律與 App
            Store／Google Play 使用規範。
          </li>
          <li>
            <span className="text-fg">帳號：</span>
            若您啟用 Google／Apple
            登入，應妥善保管帳號與裝置安全。您對帳號下之操作與上傳內容負責。
          </li>
          <li>
            <span className="text-fg">可接受使用：</span>
            禁止濫用天梯、偽造或操控分數以規避系統校驗、干擾服務、逆向工程、未經授權之商業轉售，或以本服務從事違法行為。
          </li>
          <li>
            <span className="text-fg">服務變更：</span>
            我們得基於維運、安全或法規需要更新功能、暫停或終止部分服務；重大變更將於官網或
            App 內適當揭示。
          </li>
          <li>
            <span className="text-fg">責任限制：</span>
            在法律允許範圍內，本服務依「現況」提供；我們不就間接、附帶或衍生損害負責。天梯成績為使用者自報並經系統範圍與配額校驗之摘要，不構成官方賽事或實驗室認證。
          </li>
        </ul>
      </LegalPolicyCard>

      <LegalPolicyCard
        id="terms-health"
        kicker="健康與運動安全"
        title="健康與運動安全免責聲明"
        icon={ScrollText}
      >
        <p>
          最強肉體為健身自我追蹤與體能量化工具，
          <LegalEm>不提供醫療診斷、治療建議或緊急醫療指示</LegalEm>
          。評測結果、雷達分數、戰力引擎分析與訓練相關提示僅供個人訓練紀錄與天梯交流，不作醫療診斷、處方或臨床用途。
        </p>
        <p>
          高強度運動請先評估自身健康狀況；若出現胸痛、暈眩、呼吸困難或其他不適，請立即停止並尋求專業醫療協助。因使用本服務所產生之訓練決策與身體風險，由使用者自行承擔。
        </p>
        <p>
          開始任何新訓練計畫前，建議視需要諮詢合格醫療或運動專業人員，尤其是有既有疾病、受傷史或懷孕等情況者。
        </p>
      </LegalPolicyCard>

      <LegalPolicyCard
        id="terms-ip"
        kicker="權利歸屬"
        title="智慧財產權說明"
        icon={ScrollText}
      >
        <p>
          本服務之軟體、介面、商標、文案、視覺設計、評測演算法說明、科學基準呈現、戰報版型與相關素材，除另有標示或屬使用者上傳之內容外，其智慧財產權歸開發者或其授權人所有。
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <span className="text-fg">授權範圍：</span>
            我們授予您個人、非專屬、不可轉讓之有限授權，僅供依本條款於支援裝置上使用本
            App。
          </li>
          <li>
            <span className="text-fg">使用者內容：</span>
            您保留對自己輸入之評測數據與上傳頭像等內容之權利；當您啟用雲端或天梯功能時，即授權我們為提供該功能所必要之儲存、傳輸與公開摘要展示。
          </li>
          <li>
            <span className="text-fg">禁止事項：</span>
            未經書面同意，不得重製、散布、改作、公開傳輸本服務之受保護內容，或移除權利聲明。
          </li>
        </ul>
      </LegalPolicyCard>

      <LegalPolicyCard
        id="terms-subscription"
        kicker="App Store · Guideline 3.1.2"
        title="Pro 會員自動續訂條款"
        icon={ScrollText}
      >
        <p>
          Pro 為自動續訂訂閱方案，用於解鎖雲端備份與還原、全球／俱樂部天梯完整互動，以及
          DYNO INTEL 等進階連線權益（實際權益以 App 內與商店商品頁為準）。參考標價：Pro
          Monthly <span className="text-fg">{PRO_MONTHLY_USD}</span>
          ／月；Pro Annual{' '}
          <span className="text-fg">{PRO_ANNUAL_USD}</span>
          ／年。實際價格與幣別以您購買時 App Store 顯示為準。
        </p>
        <p>
          創世早鳥席為一次性應用內購買（終身免訂閱進入全球天梯之權益路徑），
          <LegalEm>不適用</LegalEm>
          下列自動續訂規則；其亦不必然解鎖 AI
          深度分析與完整雲端備份（以產品說明為準）。
        </p>
        <p className="text-fg">Apple App Store 自動續訂規則：</p>
        <ul className="list-disc space-y-2.5 pl-5">
          <li>
            <span className="text-fg">(a) Apple ID 扣款：</span>
            訂閱方案（Pro Monthly／Pro
            Annual）確認購買後，費用將直接向您的 Apple ID 帳戶扣款。
          </li>
          <li>
            <span className="text-fg">(b) 自動續訂與關閉期限：</span>
            訂閱將自動續訂，除非您在當前訂閱期結束前至少 24
            小時關閉自動續訂功能。
          </li>
          <li>
            <span className="text-fg">(c) 續訂扣款時點：</span>
            系統將於本期結束前 24 小時內向您的帳戶收取續訂費用。
          </li>
          <li>
            <span className="text-fg">(d) 管理與取消：</span>
            購買後您隨時可前往 iPhone「設定」→「Apple
            ID」→「訂閱項目」中管理或取消訂閱。取消後，本期已付費權益通常可使用至當期結束。
          </li>
        </ul>
        <p>
          若您透過 Google Play 訂閱，扣款與管理依 Google 帳號及 Play
          商店訂閱設定為準；付款仍由對應應用商店處理，我們與 RevenueCat{' '}
          <LegalEm>不經手信用卡號</LegalEm>。
        </p>
        <p>
          您可於商店使用「恢復購買」重新同步已購權益。退款請求依 Apple／Google
          各平台退款政策處理。
        </p>
      </LegalPolicyCard>

      <LegalPolicyCard
        id="terms-contact"
        kicker="聯絡與修訂"
        title="聯絡方式與條款更新"
        icon={ScrollText}
      >
        <p>
          開發者／客服聯絡信箱： <SupportMailLink />
        </p>
        <p>
          資料蒐集、本機儲存、Firebase／RevenueCat 用途與帳號刪除方式，請參閱{' '}
          <Link to="/privacy" className={LEGAL_INLINE_LINK_CLASS}>
            隱私權政策
          </Link>
          。
        </p>
        <p>
          本條款生效與最後修訂日期為{' '}
          <span className="text-fg">{EFFECTIVE_DATE}</span>
          。我們可能更新本頁以反映產品或法規變化；重大變更將於官網或 App
          內揭示。繼續使用即表示您同意更新後的條款。
        </p>
      </LegalPolicyCard>
    </LegalDocShell>
  );
}
