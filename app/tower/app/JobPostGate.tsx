// @ts-nocheck
'use client'

// «Размещать объявления можно с подпиской от $10/мес»: what Basic and Admin
// give + the PERSONAL pay link (prefetched by the server, opened right inside
// the tap — same flow as the review gate). Viewing and writing need nothing.
// post = Post from GET jobs?view=post (or the 'gate' error of a POST).
import { Lock, RefreshCw, AlertCircle } from 'lucide-react'
import { LISTING_LIMITS } from '@/lib/tower-app-shared'
import { useApp } from './ctx'
import { Btn, Card } from './ui'
import s from './miniapp.module.css'

export default function JobPostGate({ post, onRecheck = null, checking = false }) {
  const { openLink, openTg } = useApp()
  const basic = post?.prices?.basic ?? 10
  const admin = post?.prices?.admin ?? 30
  const pay = () => (post?.pay ? openLink(post.pay) : openTg(post?.bot))

  if (post?.unknown) {
    return (
      <>
        <div className={s.gateHero}><AlertCircle size={26} /></div>
        <h2 className={s.screenH2}>Не удалось проверить подписку</h2>
        <p className={s.lead}>Telegram или оплата сейчас не отвечают — попробуй чуть позже.</p>
        {onRecheck && (
          <Btn block variant="soft" loading={checking} icon={<RefreshCw size={16} />} onClick={onRecheck}>
            Проверить снова
          </Btn>
        )}
      </>
    )
  }

  return (
    <>
      <div className={s.gateHero}><Lock size={26} /></div>
      <h2 className={s.screenH2}>Размещать объявления можно с подпиской от ${basic}/мес</h2>
      <p className={s.lead}>
        Смотреть объявления и писать авторам может каждый. Разместить своё — вакансию или «ищу работу» — можно с подпиской.
      </p>
      <Card>
        <div className={s.planRow}>
          <div className={s.planHead}><b>Basic</b><span className={s.planPrice}>${basic}/мес</span></div>
          <div className={s.planText}>
            Объявления на доске «Работа»: вакансии и «ищу работу». Плюс группа, рейтинг, отзывы и команды.
          </div>
        </div>
        <div className={s.divider} />
        <div className={s.planRow}>
          <div className={s.planHead}><b>Admin</b><span className={s.planPrice}>${admin}/мес</span></div>
          <div className={s.planText}>
            Всё из Basic + вакансия сразу появляется и в группе, а на доске — с 📢 наверху {LISTING_LIMITS.BOOST_DAYS} дней.
            Значок «Реклама» в группе.
          </div>
        </div>
      </Card>
      <Btn block onClick={pay} track="tower_job_gate_pay" style={{ marginTop: 16 }}>Оформить подписку</Btn>
      {onRecheck && (
        <Btn
          block
          variant="ghost"
          size="md"
          loading={checking}
          icon={<RefreshCw size={16} />}
          onClick={onRecheck}
          style={{ marginTop: 8 }}
        >
          Проверить снова
        </Btn>
      )}
      <p className={s.smallNote}>Уже оплатил? Вернись сюда — проверим сами.</p>
    </>
  )
}
