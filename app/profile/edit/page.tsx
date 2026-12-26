// @ts-nocheck
'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { MapPin, Calendar } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { PageLoader } from '@/components/Loading'
import ThemeToggle from '@/components/ThemeToggle'
import LocationPicker from '@/components/LocationPicker'
import TowerLinkControl from '@/components/TowerLinkControl'

const ACTIVITY_GROUPS = [
  {
    label: '🏃 Active & Outdoors',
    activities: [
      { id: 'hiking', emoji: '🥾', label: 'Hiking' },
      { id: 'running', emoji: '🏃', label: 'Running' },
      { id: 'gym_partner', emoji: '💪', label: 'Gym Partner' },
      { id: 'cycling', emoji: '🚴', label: 'Cycling' },
      { id: 'swimming', emoji: '🏊', label: 'Swimming' },
      { id: 'cold_plunge', emoji: '🧊', label: 'Cold Plunge/Sauna' },
      { id: 'yoga', emoji: '🧘', label: 'Yoga' },
      { id: 'martial_arts', emoji: '🥋', label: 'Martial Arts' },
      { id: 'climbing', emoji: '🧗', label: 'Climbing' },
      { id: 'pickleball', emoji: '🏓', label: 'Pickleball' },
    ],
  },
  {
    label: '🎮 Fun & Social',
    activities: [
      { id: 'game_night', emoji: '🎮', label: 'Game Night' },
      { id: 'movie_night', emoji: '🎬', label: 'Movie Night' },
      { id: 'night_out', emoji: '🍸', label: 'Night Out' },
      { id: 'bar_hopping', emoji: '🍺', label: 'Bar Hopping' },
      { id: 'karaoke', emoji: '🎤', label: 'Karaoke' },
      { id: 'festival_crew', emoji: '🎪', label: 'Festival Crew' },
      { id: 'travel_buddy', emoji: '✈️', label: 'Travel Buddy' },
      { id: 'wing_person', emoji: '😎', label: 'Wing Person' },
      { id: 'comedy_show', emoji: '😂', label: 'Comedy Show' },
    ],
  },
  {
    label: '🧠 Mind & Growth',
    activities: [
      { id: 'deep_chat', emoji: '🫂', label: 'Deep Chat' },
      { id: 'debate_club', emoji: '🗣️', label: 'Debate Club' },
      { id: 'book_club', emoji: '📚', label: 'Book Club' },
      { id: 'language_exchange', emoji: '🌐', label: 'Language Exchange' },
      { id: 'career_talk', emoji: '💼', label: 'Career Talk' },
      { id: 'money_talk', emoji: '💰', label: 'Money Talk' },
      { id: 'journaling', emoji: '📓', label: 'Journaling Together' },
      { id: 'accountability_partner', emoji: '🎯', label: 'Accountability Partner' },
      { id: 'storytelling_night', emoji: '📖', label: 'Storytelling Night' },
    ],
  },
  {
    label: '🎨 Creative & Skills',
    activities: [
      { id: 'music_lesson', emoji: '🎸', label: 'Music Lesson' },
      { id: 'art_together', emoji: '🎨', label: 'Art Together' },
      { id: 'photography_walk', emoji: '📸', label: 'Photography Walk' },
      { id: 'cooking_together', emoji: '🍳', label: 'Cooking Together' },
      { id: 'dance', emoji: '💃', label: 'Dance' },
      { id: 'improv_acting', emoji: '🎭', label: 'Improv/Acting' },
      { id: 'writing_club', emoji: '✍️', label: 'Writing Club' },
    ],
  },
  {
    label: '🫂 Emotional & Support',
    activities: [
      { id: 'vent_session', emoji: '💬', label: 'Vent Session' },
      { id: '3am_talk', emoji: '🌙', label: '3am Talk' },
      { id: 'hype_person', emoji: '🔥', label: 'Hype Person' },
      { id: 'sobriety_buddy', emoji: '🌿', label: 'Sobriety Buddy' },
      { id: 'silence_buddy', emoji: '🤫', label: 'Silence Buddy' },
      { id: 'grief_support', emoji: '🤍', label: 'Grief Support' },
      { id: 'ugly_cry_buddy', emoji: '😭', label: 'Ugly Cry Buddy' },
    ],
  },
  {
    label: '🔮 Spiritual & Sacred',
    activities: [
      { id: 'meditation_circle', emoji: '🧘', label: 'Meditation Circle' },
      { id: 'breathwork', emoji: '🌬️', label: 'Breathwork' },
      { id: 'sound_healing', emoji: '🔔', label: 'Sound Healing' },
      { id: 'cacao_ceremony', emoji: '🍫', label: 'Cacao Ceremony' },
      { id: 'girls_circle', emoji: '🌸', label: 'Girls Circle' },
      { id: 'mens_circle', emoji: '🔥', label: "Men's Circle" },
      { id: 'tarot', emoji: '🔮', label: 'Tarot/Human Design' },
      { id: 'retreat_buddy', emoji: '🏕️', label: 'Retreat Buddy' },
      { id: 'psychedelic_integration', emoji: '🌀', label: 'Psychedelic Integration' },
      { id: 'nature_ritual', emoji: '🌿', label: 'Nature Ritual' },
      { id: 'lucid_dream_club', emoji: '💫', label: 'Lucid Dream Club' },
    ],
  },
  {
    label: '☕ Chill & Everyday',
    activities: [
      { id: 'coffee_chat', emoji: '☕', label: 'Coffee Chat' },
      { id: 'digital_detox_walk', emoji: '📵', label: 'Digital Detox Walk' },
      { id: 'skincare_night', emoji: '✨', label: 'Skincare Night' },
      { id: 'smoke_buddy', emoji: '💨', label: 'Smoke Buddy' },
      { id: 'astrology_session', emoji: '⭐', label: 'Astrology Session' },
      { id: 'coworking', emoji: '💻', label: 'Coworking' },
      { id: 'errand_buddy', emoji: '🛒', label: 'Errand Buddy' },
    ],
  },
]

const ALL_ACTIVITIES = ACTIVITY_GROUPS.flatMap(g => g.activities)

const LANGUAGES = [
  'English', 'Spanish', 'Russian', 'French', 'German', 'Portuguese',
  'Mandarin', 'Japanese', 'Korean', 'Arabic', 'Hindi', 'Italian',
  'Turkish', 'Dutch', 'Polish', 'Ukrainian', 'Hebrew', 'Swahili',
]

export default function EditProfilePage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [userId, setUserId] = useState(null)
  const [avatarFile, setAvatarFile] = useState(null)
  const [avatarPreview, setAvatarPreview] = useState(null)
  const [packages, setPackages] = useState([])
  const [showAddForm, setShowAddForm] = useState(false)
  const [newPkg, setNewPkg] = useState({ title: '', activity_type: '', description: '', price_per_session: '', is_free: false, scheduled_at: '', crew_id: '' })
  const [editingPkg, setEditingPkg] = useState<string | null>(null)
  const [editPkg, setEditPkg] = useState({ title: '', activity_type: '', description: '', price_per_session: '', is_free: false, scheduled_at: '' })
  const [myCrews, setMyCrews] = useState<Array<{ id: string; name: string }>>([])
  const [selectedLanguages, setSelectedLanguages] = useState([])
  const [form, setForm] = useState({ full_name: '', username: '', bio: '', city: '', country: '', avatar_url: '', crypto_tip_address: '', crypto_tip_chain: 'USDT' })
  const [hideFromGraph, setHideFromGraph] = useState(false)
  const [showOnGraph, setShowOnGraph] = useState(false)
  const [locationShared, setLocationShared] = useState(false)
  const [locating, setLocating] = useState(false)
  const [companion, setCompanion] = useState<any>(null)
  const [companionName, setCompanionName] = useState('Bestie')
  const [companionType, setCompanionType] = useState('spark')
  const [savingCompanion, setSavingCompanion] = useState(false)
  const [companionSaved, setCompanionSaved] = useState(false)
  const [isPlus, setIsPlus] = useState(false)
  const [companionProvider, setCompanionProvider] = useState('claude')
  const [companionApiKey, setCompanionApiKey] = useState('')

  const DAYS = [
    { id: 'mon', label: 'Mon' }, { id: 'tue', label: 'Tue' }, { id: 'wed', label: 'Wed' },
    { id: 'thu', label: 'Thu' }, { id: 'fri', label: 'Fri' }, { id: 'sat', label: 'Sat' },
    { id: 'sun', label: 'Sun' },
  ]
  const defaultAvail = () => Object.fromEntries(DAYS.map(d => [d.id, { on: false, from: '09:00', to: '20:00' }]))
  const [availability, setAvailability] = useState(defaultAvail())

  useEffect(() => {
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login?next=' + encodeURIComponent('/profile/edit')); return }
      setUserId(session.user.id)
      const [{ data }, { data: crews }] = await Promise.all([
        supabase.from('users').select('*, activity_packages(*)').eq('id', session.user.id).single(),
        supabase.from('crew_members').select('crew:crews(id, name)').eq('user_id', session.user.id),
      ])
      if (data) {
        setForm({ full_name: data.full_name || '', username: data.username || '', bio: data.bio || '', city: data.city || '', country: data.country || '', avatar_url: data.avatar_url || '', crypto_tip_address: data.crypto_tip_address || '', crypto_tip_chain: data.crypto_tip_chain || 'USDT' })
        setPackages(data.activity_packages || [])
        setSelectedLanguages(data.languages || [])
        if (data.availability) setAvailability({ ...defaultAvail(), ...data.availability })
        if (data.lat && data.lng) setLocationShared(true)
        if (data.avatar_url) setAvatarPreview(data.avatar_url)
        setHideFromGraph(!!data.hide_from_graph)
        setShowOnGraph(!!data.show_on_graph)
        const plusActive = data.subscription_tier === 'plus' &&
          (!data.plus_expires_at || new Date(data.plus_expires_at) > new Date())
        setIsPlus(plusActive)
      }
      setMyCrews((crews || []).map((c: any) => c.crew).filter(Boolean))

      // Load companion
      const { data: comp } = await supabase.from('companions').select('*').eq('user_id', session.user.id).single()
      if (comp) {
        setCompanion(comp)
        setCompanionName(comp.name || 'Bestie')
        setCompanionType(comp.type || 'spark')
        setCompanionProvider(comp.provider || 'claude')
        setCompanionApiKey(comp.api_key || '')
      }

      setLoading(false)
    }
    load()
  }, [])

  const handleAvatarChange = (e) => {
    const file = e.target.files[0]
    if (!file) return
    setAvatarFile(file)
    setAvatarPreview(URL.createObjectURL(file))
  }

  // Picker returns a normalized "City, State, Country" string on pick —
  // split it so `city` stays a clean, matchable value (density depends on it).
  // Plain typing (no commas) just writes the city field.
  const handleCityChange = (v) => {
    const parts = v.split(',').map(p => p.trim()).filter(Boolean)
    if (parts.length >= 2) {
      setForm(f => ({ ...f, city: parts[0], country: parts[parts.length - 1] }))
    } else {
      setForm(f => ({ ...f, city: v }))
    }
  }

  const toggleLanguage = (lang) => {
    setSelectedLanguages(prev =>
      prev.includes(lang) ? prev.filter(l => l !== lang) : [...prev, lang]
    )
  }

  const shareLocation = async () => {
    const city = form.city.trim()
    if (!city) return
    setLocating(true)
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(city)}&format=json&limit=1`)
      const data = await res.json()
      if (data && data[0]) {
        const lat = parseFloat(parseFloat(data[0].lat).toFixed(2))
        const lng = parseFloat(parseFloat(data[0].lon).toFixed(2))
        const { data: { session } } = await supabase.auth.getSession()
        await supabase.from('users').update({ lat, lng }).eq('id', session.user.id)
        setLocationShared(true)
      }
    } catch {}
    setLocating(false)
  }

  const removeLocation = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    await supabase.from('users').update({ lat: null, lng: null }).eq('id', session.user.id)
    setLocationShared(false)
  }

  const handleSave = async () => {
    setSaving(true)
    const { data: { session } } = await supabase.auth.getSession()
    const uid = session?.user?.id || userId
    if (!uid) { setSaving(false); return }

    let avatar_url = form.avatar_url
    if (avatarFile) {
      const ext = avatarFile.name.split('.').pop()
      const path = `${uid}/avatar.${ext}`
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, avatarFile, { upsert: true, contentType: avatarFile.type })
      if (!uploadError) {
        const { data } = supabase.storage.from('avatars').getPublicUrl(path)
        avatar_url = `${data.publicUrl}?t=${Date.now()}`
      }
    }

    const { error } = await supabase.from('users').update({
      full_name: form.full_name,
      username: form.username,
      bio: form.bio,
      city: form.city,
      country: form.country,
      avatar_url,
      crypto_tip_address: form.crypto_tip_address.trim() || null,
      crypto_tip_chain: form.crypto_tip_address.trim() ? form.crypto_tip_chain : null,
      languages: selectedLanguages,
      availability,
      hide_from_graph: hideFromGraph,
      show_on_graph: showOnGraph,
    }).eq('id', uid)

    setSaving(false)
    if (!error) {
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    }
  }

  const handleDeletePackage = async (id) => {
    await supabase.from('activity_packages').delete().eq('id', id)
    setPackages(p => p.filter(pkg => pkg.id !== id))
  }

  const handleAddPackage = async () => {
    if (!newPkg.title || !newPkg.activity_type) return
    const { data: { session } } = await supabase.auth.getSession()
    const uid = session?.user?.id || userId
    const { data } = await supabase.from('activity_packages').insert({
      user_id: uid,
      title: newPkg.title,
      activity_type: newPkg.activity_type,
      description: newPkg.description,
      // Only Plus members can charge — everyone else is forced free
      price_per_session: (!isPlus || newPkg.is_free) ? 0 : parseFloat(newPkg.price_per_session) || 0,
      is_free: !isPlus ? true : newPkg.is_free,
      scheduled_at: newPkg.scheduled_at ? new Date(newPkg.scheduled_at).toISOString() : null,
      crew_id: newPkg.crew_id || null,
    }).select().single()
    if (data) {
      setPackages(p => [...p, data])
      setNewPkg({ title: '', activity_type: '', description: '', price_per_session: '', is_free: false, scheduled_at: '', crew_id: '' })
      setShowAddForm(false)
    }
  }

  const handleSaveCompanion = async () => {
    if (!userId || savingCompanion) return
    setSavingCompanion(true)
    await supabase.from('companions').upsert(
      {
        user_id: userId,
        type: companionType,
        name: companionName.trim() || 'Bestie',
        // Premium fields are only meaningful for Plus members
        ...(isPlus ? { provider: companionProvider, api_key: companionApiKey.trim() || null } : {}),
      },
      { onConflict: 'user_id' }
    )
    setSavingCompanion(false)
    setCompanionSaved(true)
    setTimeout(() => setCompanionSaved(false), 2000)
  }

  const startEdit = (pkg) => {
    setEditingPkg(pkg.id)
    setEditPkg({
      title: pkg.title || '',
      activity_type: pkg.activity_type || '',
      description: pkg.description || '',
      price_per_session: pkg.price_per_session?.toString() || '',
      is_free: pkg.is_free || false,
      // DB stores UTC; shift so the datetime-local input shows local wall-clock time
      scheduled_at: pkg.scheduled_at
        ? (() => { const d = new Date(pkg.scheduled_at); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) })()
        : '',
    })
  }

  const handleUpdatePackage = async (id) => {
    const { data } = await supabase.from('activity_packages').update({
      title: editPkg.title,
      activity_type: editPkg.activity_type,
      description: editPkg.description,
      // Without Plus the price can't be edited, so an existing one stays as it is
      ...(isPlus ? {
        price_per_session: editPkg.is_free ? 0 : parseFloat(editPkg.price_per_session) || 0,
        is_free: editPkg.is_free,
      } : {}),
      scheduled_at: editPkg.scheduled_at ? new Date(editPkg.scheduled_at).toISOString() : null,
    }).eq('id', id).select().single()
    if (data) {
      setPackages(p => p.map(pkg => pkg.id === id ? data : pkg))
      setEditingPkg(null)
    }
  }

  const getActivityLabel = (id) => {
    const a = ALL_ACTIVITIES.find(a => a.id === id)
    return a ? `${a.emoji} ${a.label}` : id.replace(/_/g, ' ')
  }

  const inputStyle = { width: '100%', padding: '12px 16px', borderRadius: '12px', fontSize: '14px', outline: 'none', background: 'var(--surface-1)', border: '1px solid var(--border)', color: 'var(--text-primary)', boxSizing: 'border-box', fontFamily: 'Plus Jakarta Sans, sans-serif' }
  const labelStyle = { fontSize: '13px', fontWeight: 500, color: 'var(--text-muted)', display: 'block', marginBottom: '8px' }
  const sectionStyle = { background: 'var(--surface-1)', border: '1px solid var(--border)', borderRadius: '20px', padding: '24px', marginBottom: '20px' }

  if (loading) return <PageLoader message="Loading your profile…" />

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
      <style>{`
        select option, select optgroup {
          background: var(--surface-3);
          color: var(--text-primary);
        }
        select optgroup {
          color: #D4AF37;
          font-weight: 600;
        }
      `}</style>
      <nav style={{ position: 'sticky', top: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', background: 'var(--nav-bg)', backdropFilter: 'blur(20px)', borderBottom: '1px solid var(--border)' }}>
        <Link href="/" style={{ fontFamily: 'DM Serif Display, serif', fontSize: '20px', fontWeight: 700, color: '#D4AF37', textDecoration: 'none' }}>BESTIE</Link>
        <div style={{ display: 'flex', gap: '12px' }}>
          <Link href="/dashboard" style={{ fontSize: '14px', color: 'var(--text-muted)', textDecoration: 'none', padding: '8px 16px', borderRadius: '10px', border: '1px solid var(--border)' }}>← Dashboard</Link>
          <button onClick={handleSave} disabled={saving} style={{ fontSize: '14px', fontWeight: 600, padding: '8px 20px', borderRadius: '10px', background: saved ? 'rgba(52,211,153,0.15)' : 'linear-gradient(135deg, #D4AF37 0%, #B8960C 100%)', color: saved ? '#34D399' : 'var(--bg)', border: saved ? '1px solid rgba(52,211,153,0.3)' : 'none', cursor: 'pointer' }}>
            {saving ? 'Saving...' : saved ? '✓ Saved!' : 'Save changes'}
          </button>
        </div>
      </nav>

      <div style={{ maxWidth: '640px', margin: '0 auto', padding: '40px 24px' }}>
        <h1 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '28px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '32px' }}>Edit Profile</h1>

        {/* Sparks */}
        <div style={sectionStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <div>
              <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '4px' }}>Sparks ✨</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>Every Spark you earn or spend, on the record.</p>
            </div>
            <a href="/sparks/history" style={{ flexShrink: 0, padding: '10px 16px', borderRadius: '11px', fontSize: '13px', fontWeight: 700, background: 'rgba(212,175,55,0.10)', border: '1px solid rgba(212,175,55,0.3)', color: '#D4AF37', textDecoration: 'none' }}>History →</a>
          </div>
        </div>

        {/* Appearance */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '20px' }}>Appearance</h3>
          <ThemeToggle />
        </div>

        {/* Photo */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '20px' }}>Profile Photo</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <div style={{ width: '80px', height: '80px', borderRadius: '20px', overflow: 'hidden', border: '2px solid rgba(212,175,55,0.3)', flexShrink: 0, background: 'var(--surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {avatarPreview ? <img src={avatarPreview} alt="avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: '28px', color: '#D4AF37' }}>{form.full_name?.[0] || '?'}</span>}
            </div>
            <div>
              <label style={{ display: 'inline-block', padding: '10px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 600, background: 'var(--border)', border: '1px solid var(--border)', color: 'var(--text-primary)', cursor: 'pointer' }}>
                Upload photo
                <input type="file" accept="image/*" onChange={handleAvatarChange} aria-label="Upload avatar photo" style={{ display: 'none' }} />
              </label>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>JPG, PNG up to 5MB</p>
            </div>
          </div>
        </div>

        {/* Basic Info */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '20px' }}>Basic Info</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="form-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={labelStyle}>Full name</label>
                <input value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Your name" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Username</label>
                <input value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '_') }))} placeholder="your_username" style={inputStyle} />
              </div>
            </div>
            <div>
              <label style={labelStyle}>Bio</label>
              <textarea value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))} placeholder="Tell people who you are..." rows={4} style={{ ...inputStyle, resize: 'none', lineHeight: 1.6 }} maxLength={300} />
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', textAlign: 'right' }}>{form.bio.length}/300</p>
            </div>
          </div>
        </div>

        {/* Location */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '20px' }}>Location</h3>
          <div className="form-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <label style={labelStyle}>City</label>
              <LocationPicker
                mode="cities"
                value={form.city}
                onChange={handleCityChange}
                placeholder="Austin"
                style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
              />
            </div>
            <div>
              <label style={labelStyle}>State / Country</label>
              <input value={form.country} onChange={e => setForm(f => ({ ...f, country: e.target.value }))} placeholder="TX" style={inputStyle} />
            </div>
          </div>

          {/* Crypto tips (non-custodial: paid straight to your wallet) */}
          <div style={{ marginTop: '16px' }}>
            <label style={labelStyle}>Crypto tip address <span style={{ fontWeight: 400 }}>(optional)</span></label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <select value={form.crypto_tip_chain} onChange={e => setForm(f => ({ ...f, crypto_tip_chain: e.target.value }))} style={{ ...inputStyle, width: '110px', flexShrink: 0, cursor: 'pointer' }}>
                <option value="USDT">USDT</option>
                <option value="USDC">USDC</option>
                <option value="BTC">BTC</option>
                <option value="ETH">ETH</option>
                <option value="SOL">SOL</option>
              </select>
              <input value={form.crypto_tip_address} onChange={e => setForm(f => ({ ...f, crypto_tip_address: e.target.value }))} placeholder="Your wallet address" style={inputStyle} />
            </div>
            <p style={{ fontSize: '11px', color: 'var(--text-dim)', marginTop: '6px', lineHeight: 1.5 }}>
              Shown on your passport so people can tip you directly. Bestie never touches the funds — payments go straight to your wallet. Double-check the address.
            </p>
          </div>
        </div>

        {/* Telegram «Вышки в США» — link status (saves on its own, not via handleSave) */}
        <div id="telegram" style={{ scrollMarginTop: '80px' }}><TowerLinkControl /></div>

        {/* Privacy */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '8px' }}>Privacy</h3>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px', borderRadius: '12px', background: hideFromGraph ? 'rgba(212,175,55,0.06)' : 'transparent', border: hideFromGraph ? '1px solid rgba(212,175,55,0.25)' : '1px solid var(--border)', cursor: 'pointer', transition: 'all 0.15s' }}>
            <input
              type="checkbox"
              checked={hideFromGraph}
              onChange={e => setHideFromGraph(e.target.checked)}
              style={{ marginTop: '2px', accentColor: '#D4AF37', cursor: 'pointer' }}
            />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>Hide me from My Circle</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>Other people won't see who you've met or had sessions with. Your profile and bookings still work as usual.</div>
            </div>
          </label>

          {/* Join the graph — Plus only */}
          <div style={{ marginTop: '12px' }}>
            {isPlus ? (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px', borderRadius: '12px', background: showOnGraph ? 'rgba(155,127,255,0.08)' : 'transparent', border: showOnGraph ? '1px solid rgba(155,127,255,0.35)' : '1px solid var(--border)', cursor: 'pointer', transition: 'all 0.15s' }}>
                <input
                  type="checkbox"
                  checked={showOnGraph}
                  onChange={e => setShowOnGraph(e.target.checked)}
                  style={{ marginTop: '2px', accentColor: '#9B7FFF', cursor: 'pointer' }}
                />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '2px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>🕸️ Show me in My Circle</span>
                    <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(155,127,255,0.15)', border: '1px solid rgba(155,127,255,0.4)', color: '#9B7FFF' }}>PLUS</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>Appear on the graph even before your first session, so people can discover you.</div>
                </div>
              </label>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px', borderRadius: '12px', background: 'rgba(155,127,255,0.06)', border: '1px solid rgba(155,127,255,0.2)' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>🕸️ Show me in My Circle</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>Appear on the graph and let people discover you — a Plus feature.</div>
                </div>
                <a href="/plus" style={{ flexShrink: 0, padding: '8px 14px', borderRadius: '999px', background: 'linear-gradient(135deg, #9B7FFF, #7C5CFF)', color: '#fff', fontSize: '12px', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap' }}>Plus →</a>
              </div>
            )}
          </div>
        </div>

        {/* Languages */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '8px' }}>Languages</h3>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>Select languages you speak</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {LANGUAGES.map(lang => {
              const selected = selectedLanguages.includes(lang)
              return (
                <button key={lang} onClick={() => toggleLanguage(lang)} style={{ padding: '8px 16px', borderRadius: '999px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', background: selected ? 'rgba(212,175,55,0.15)' : 'var(--surface-1b)', border: selected ? '1px solid rgba(212,175,55,0.5)' : '1px solid var(--border-strong)', color: selected ? '#D4AF37' : 'var(--text-muted)', transition: 'all 0.15s' }}>
                  {lang}
                </button>
              )
            })}
          </div>
          {selectedLanguages.length > 0 && (
            <p style={{ fontSize: '12px', color: '#D4AF37', marginTop: '12px' }}>Selected: {selectedLanguages.join(', ')}</p>
          )}
        </div>

        {/* Activities */}
        <div style={sectionStyle}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '16px' }}>My Activities</h3>
          {packages.length === 0 && <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '16px' }}>No activities added yet — pick what you love doing below to get started.</p>}
          {packages.map(pkg => (
            <div key={pkg.id} style={{ marginBottom: '8px' }}>
              {editingPkg === pkg.id ? (
                <div style={{ padding: '16px', borderRadius: '14px', background: 'rgba(155,143,255,0.05)', border: '1px solid rgba(155,143,255,0.2)' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div>
                      <label style={labelStyle}>Title</label>
                      <input value={editPkg.title} onChange={e => setEditPkg(p => ({ ...p, title: e.target.value }))} style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Type</label>
                      <select value={editPkg.activity_type} onChange={e => setEditPkg(p => ({ ...p, activity_type: e.target.value }))} style={{ ...inputStyle, cursor: 'pointer' }}>
                        <option value="">Select activity type...</option>
                        {ACTIVITY_GROUPS.map(group => (
                          <optgroup key={group.label} label={group.label}>
                            {group.activities.map(a => (
                              <option key={a.id} value={a.id}>{a.emoji} {a.label}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>Description</label>
                      <input value={editPkg.description} onChange={e => setEditPkg(p => ({ ...p, description: e.target.value }))} placeholder="What you'll do together..." style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Next session date & time (optional)</label>
                      <input type="datetime-local" value={editPkg.scheduled_at} onChange={e => setEditPkg(p => ({ ...p, scheduled_at: e.target.value }))} style={{ ...inputStyle, colorScheme: 'dark' }} />
                    </div>
                    {isPlus ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <input type="checkbox" checked={editPkg.is_free} onChange={e => setEditPkg(p => ({ ...p, is_free: e.target.checked }))} id={`edit_free_${pkg.id}`} />
                          <label htmlFor={`edit_free_${pkg.id}`} style={{ fontSize: '14px', color: 'var(--text-primary)', cursor: 'pointer' }}>Free match</label>
                        </div>
                        {!editPkg.is_free && (
                          <div>
                            <label style={labelStyle}>Price ($)</label>
                            <input type="number" value={editPkg.price_per_session} onChange={e => setEditPkg(p => ({ ...p, price_per_session: e.target.value }))} placeholder="20" style={inputStyle} />
                          </div>
                        )}
                      </>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px', borderRadius: '12px', background: 'rgba(155,127,255,0.06)', border: '1px solid rgba(155,127,255,0.2)' }}>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>💰 Paid sessions are a Plus feature.</div>
                        <a href="/plus" style={{ flexShrink: 0, padding: '8px 14px', borderRadius: '999px', background: 'linear-gradient(135deg, #9B7FFF, #7C5CFF)', color: '#fff', fontSize: '12px', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap' }}>Plus →</a>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button onClick={() => setEditingPkg(null)} style={{ flex: 1, padding: '10px', borderRadius: '10px', fontSize: '14px', background: 'none', border: '1px solid var(--border)', color: 'var(--text-muted)', cursor: 'pointer' }}>Cancel</button>
                      <button onClick={() => handleUpdatePackage(pkg.id)} style={{ flex: 2, padding: '10px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, background: 'linear-gradient(135deg, #D4AF37 0%, #B8960C 100%)', color: 'var(--bg)', border: 'none', cursor: 'pointer' }}>Save changes</button>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: '12px', background: 'var(--surface-1)', border: '1px solid var(--border)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{pkg.title}</p>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{getActivityLabel(pkg.activity_type)} · {pkg.is_free ? 'Free' : `$${pkg.price_per_session}/session`}</p>
                    {pkg.scheduled_at && (
                      <p style={{ fontSize: '12px', color: '#D4AF37', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Calendar size={12} strokeWidth={2} /> {new Date(pkg.scheduled_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                    <button onClick={() => startEdit(pkg)} style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '13px', padding: '4px 10px', borderRadius: '8px' }}>Edit</button>
                    <button onClick={() => handleDeletePackage(pkg.id)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '20px', padding: '4px 8px' }}>×</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {!showAddForm ? (
            <button onClick={() => setShowAddForm(true)} style={{ width: '100%', padding: '12px', borderRadius: '12px', fontSize: '14px', fontWeight: 500, background: 'rgba(212,175,55,0.08)', border: '1px dashed rgba(212,175,55,0.3)', color: '#D4AF37', cursor: 'pointer', marginTop: '8px' }}>
              + Add activity
            </button>
          ) : (
            <div style={{ marginTop: '12px', padding: '16px', borderRadius: '14px', background: 'rgba(212,175,55,0.05)', border: '1px solid rgba(212,175,55,0.15)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={labelStyle}>Title</label>
                  <input value={newPkg.title} onChange={e => setNewPkg(p => ({ ...p, title: e.target.value }))} placeholder="Morning Trail Run" style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Type</label>
                  <select value={newPkg.activity_type} onChange={e => setNewPkg(p => ({ ...p, activity_type: e.target.value }))} style={{ ...inputStyle, cursor: 'pointer' }}>
                    <option value="">Select activity type...</option>
                    {ACTIVITY_GROUPS.map(group => (
                      <optgroup key={group.label} label={group.label}>
                        {group.activities.map(a => (
                          <option key={a.id} value={a.id}>{a.emoji} {a.label}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Description</label>
                  <input value={newPkg.description} onChange={e => setNewPkg(p => ({ ...p, description: e.target.value }))} placeholder="What you'll do together..." style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Next session date & time (optional)</label>
                  <input type="datetime-local" value={newPkg.scheduled_at} onChange={e => setNewPkg(p => ({ ...p, scheduled_at: e.target.value }))} style={{ ...inputStyle, colorScheme: 'dark' }} />
                </div>
                {isPlus ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input type="checkbox" checked={newPkg.is_free} onChange={e => setNewPkg(p => ({ ...p, is_free: e.target.checked }))} id="is_free" />
                      <label htmlFor="is_free" style={{ fontSize: '14px', color: 'var(--text-primary)', cursor: 'pointer' }}>Free match</label>
                    </div>
                    {!newPkg.is_free && (
                      <div>
                        <label style={labelStyle}>Price ($)</label>
                        <input type="number" value={newPkg.price_per_session} onChange={e => setNewPkg(p => ({ ...p, price_per_session: e.target.value }))} placeholder="20" style={inputStyle} />
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px', borderRadius: '12px', background: 'rgba(155,127,255,0.06)', border: '1px solid rgba(155,127,255,0.2)' }}>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>💰 Charge for this session</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>Free members offer free matches. Get Plus to set a price.</div>
                    </div>
                    <a href="/plus" style={{ flexShrink: 0, padding: '8px 14px', borderRadius: '999px', background: 'linear-gradient(135deg, #9B7FFF, #7C5CFF)', color: '#fff', fontSize: '12px', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap' }}>Plus →</a>
                  </div>
                )}
                {myCrews.length > 0 && (
                  <div>
                    <label style={labelStyle}>Crew exclusive (optional)</label>
                    <select
                      value={newPkg.crew_id}
                      onChange={e => setNewPkg(p => ({ ...p, crew_id: e.target.value }))}
                      style={{ ...inputStyle, cursor: 'pointer' }}
                    >
                      <option value="">Anyone can book</option>
                      {myCrews.map(c => (
                        <option key={c.id} value={c.id}>Only {c.name} members</option>
                      ))}
                    </select>
                    <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Lock this offering so only crew members can book it.
                    </p>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => setShowAddForm(false)} style={{ flex: 1, padding: '10px', borderRadius: '10px', fontSize: '14px', background: 'none', border: '1px solid var(--border)', color: 'var(--text-muted)', cursor: 'pointer' }}>Cancel</button>
                  <button onClick={handleAddPackage} style={{ flex: 2, padding: '10px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, background: 'linear-gradient(135deg, #D4AF37 0%, #B8960C 100%)', color: 'var(--bg)', border: 'none', cursor: 'pointer' }}>Add activity</button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Map visibility */}
        <div style={{ background: 'var(--surface-1)', border: '1px solid var(--border-strong)', borderRadius: '16px', padding: '20px', marginBottom: '24px' }}>
          <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}><MapPin size={14} strokeWidth={2} /> Appear on the map</p>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '16px' }}>Shows your approximate location (city-level, ~1km) so others nearby can find you. Requires your city to be set.</p>
          {locationShared ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ flex: 1, padding: '10px 14px', borderRadius: '10px', background: 'rgba(52,211,153,0.08)', border: '1px solid rgba(52,211,153,0.2)', fontSize: '13px', color: '#34D399', fontWeight: 600 }}>
                ✓ Visible on map
              </div>
              <button onClick={removeLocation} style={{ padding: '10px 14px', borderRadius: '10px', fontSize: '13px', background: 'var(--surface-1b)', border: '1px solid var(--border)', color: 'var(--text-muted)', cursor: 'pointer' }}>
                Remove
              </button>
            </div>
          ) : (
            <button onClick={shareLocation} disabled={locating || !form.city} style={{ width: '100%', padding: '11px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, background: form.city ? 'rgba(212,175,55,0.1)' : 'var(--surface-1)', border: form.city ? '1px solid rgba(212,175,55,0.3)' : '1px solid var(--border-strong)', color: form.city ? '#D4AF37' : '#444', cursor: form.city ? 'pointer' : 'not-allowed', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
              {locating ? 'Locating...' : form.city ? (<><MapPin size={14} strokeWidth={2} /> Put me on the map ({form.city})</>) : 'Add your city first'}
            </button>
          )}
        </div>

        {/* Availability */}
        <div style={{ background: 'var(--surface-1)', border: '1px solid var(--border-strong)', borderRadius: '16px', padding: '20px', marginBottom: '24px' }}>
          <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}><Calendar size={14} strokeWidth={2} /> Availability</p>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '16px' }}>Let people know when you're free to meet up</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {DAYS.map(day => {
              const slot = availability[day.id] || { on: false, from: '09:00', to: '20:00' }
              return (
                <div key={day.id} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    onClick={() => setAvailability(a => ({ ...a, [day.id]: { ...slot, on: !slot.on } }))}
                    style={{ minWidth: '52px', padding: '6px 10px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, background: slot.on ? 'rgba(212,175,55,0.15)' : 'var(--surface-1b)', border: slot.on ? '1px solid rgba(212,175,55,0.4)' : '1px solid var(--border-strong)', color: slot.on ? '#D4AF37' : '#555', cursor: 'pointer' }}
                  >
                    {day.label}
                  </button>
                  {slot.on ? (
                    <>
                      <input
                        type="time"
                        value={slot.from}
                        onChange={e => setAvailability(a => ({ ...a, [day.id]: { ...slot, from: e.target.value } }))}
                        style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', padding: '6px 10px', fontSize: '13px', colorScheme: 'dark', width: '100px' }}
                      />
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>to</span>
                      <input
                        type="time"
                        value={slot.to}
                        onChange={e => setAvailability(a => ({ ...a, [day.id]: { ...slot, to: e.target.value } }))}
                        style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-primary)', padding: '6px 10px', fontSize: '13px', colorScheme: 'dark', width: '100px' }}
                      />
                    </>
                  ) : (
                    <span style={{ fontSize: '12px', color: '#444' }}>Not available</span>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Companion settings — AI companion is paused for now; flip to true to bring the section back */}
        {false && (
        <div style={{ background: 'var(--surface-1)', borderRadius: '20px', padding: '20px', border: '1px solid rgba(52,211,153,0.15)', marginBottom: '16px' }}>
          <h3 style={{ fontFamily: 'DM Serif Display, serif', fontSize: '18px', color: 'var(--text-primary)', marginBottom: '4px' }}>AI Companion</h3>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '20px' }}>Смени тип или имя своего компаньона</p>

          {/* Type selector */}
          <p style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '1px', marginBottom: '10px' }}>ТИП</p>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
            {[
              { type: 'spark', emoji: '⚡', label: 'Spark', color: '#34D399', desc: 'Дерзкий' },
              { type: 'sage',  emoji: '🔮', label: 'Sage',  color: '#D4AF37', desc: 'Мистик' },
              { type: 'nova',  emoji: '🌀', label: 'Nova',  color: '#7B8FF5', desc: 'Футурист' },
            ].map(c => (
              <button key={c.type} onClick={() => setCompanionType(c.type)} style={{
                flex: 1, padding: '12px 8px', borderRadius: '14px', border: companionType === c.type ? `1.5px solid ${c.color}` : '1px solid var(--border)',
                background: companionType === c.type ? `${c.color}15` : '#0d0d1a',
                cursor: 'pointer', fontFamily: 'Plus Jakarta Sans, sans-serif', transition: 'all 0.2s',
              }}>
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>{c.emoji}</div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: companionType === c.type ? c.color : 'var(--text-muted)' }}>{c.label}</div>
                <div style={{ fontSize: '10px', color: '#5A5375' }}>{c.desc}</div>
              </button>
            ))}
          </div>

          {/* Name input */}
          <p style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '1px', marginBottom: '8px' }}>ИМЯ</p>
          <div style={{ display: 'flex', gap: '10px' }}>
            <input
              value={companionName}
              onChange={e => setCompanionName(e.target.value.slice(0, 20))}
              placeholder="Bestie"
              maxLength={20}
              style={{ flex: 1, padding: '10px 14px', borderRadius: '12px', fontSize: '14px', fontWeight: 600, outline: 'none', background: '#0d0d1a', border: '1px solid var(--border)', color: 'var(--text-primary)', fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            />
            <button onClick={handleSaveCompanion} disabled={savingCompanion} style={{
              padding: '10px 20px', borderRadius: '12px', fontSize: '13px', fontWeight: 600,
              background: companionSaved ? 'rgba(52,211,153,0.15)' : 'rgba(52,211,153,0.1)',
              border: companionSaved ? '1px solid rgba(52,211,153,0.4)' : '1px solid rgba(52,211,153,0.2)',
              color: companionSaved ? '#34D399' : '#34D399', cursor: 'pointer', fontFamily: 'Plus Jakarta Sans, sans-serif',
            }}>
              {savingCompanion ? '...' : companionSaved ? '✓ Saved!' : 'Save'}
            </button>
          </div>

          {/* Premium AI — connect your own key (Plus only) */}
          <div style={{ marginTop: '20px', paddingTop: '20px', borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <p style={{ fontSize: '12px', fontWeight: 600, color: '#9B7FFF', letterSpacing: '1px', margin: 0 }}>PREMIUM AI</p>
              <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(155,127,255,0.15)', border: '1px solid rgba(155,127,255,0.4)', color: '#9B7FFF' }}>PLUS</span>
            </div>

            {isPlus ? (
              <>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px', lineHeight: 1.5 }}>
                  Подключи свой AI-ключ — компаньон будет работать на твоей модели без лимитов.
                </p>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                  {[
                    { id: 'claude', label: 'Claude' },
                    { id: 'openai', label: 'OpenAI' },
                    { id: 'grok',   label: 'Grok' },
                  ].map(p => (
                    <button key={p.id} onClick={() => setCompanionProvider(p.id)} style={{
                      flex: 1, padding: '10px 8px', borderRadius: '12px',
                      border: companionProvider === p.id ? '1.5px solid #9B7FFF' : '1px solid var(--border)',
                      background: companionProvider === p.id ? 'rgba(155,127,255,0.12)' : '#0d0d1a',
                      color: companionProvider === p.id ? '#9B7FFF' : 'var(--text-muted)',
                      cursor: 'pointer', fontFamily: 'Plus Jakarta Sans, sans-serif', fontSize: '13px', fontWeight: 600,
                    }}>{p.label}</button>
                  ))}
                </div>
                <input
                  value={companionApiKey}
                  onChange={e => setCompanionApiKey(e.target.value)}
                  placeholder={companionProvider === 'claude' ? 'sk-ant-…' : companionProvider === 'openai' ? 'sk-…' : 'xai-…'}
                  type="password"
                  autoComplete="off"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '12px', fontSize: '13px', outline: 'none', background: '#0d0d1a', border: '1px solid rgba(155,127,255,0.25)', color: 'var(--text-primary)', fontFamily: 'monospace', boxSizing: 'border-box' }}
                />
                <p style={{ fontSize: '11px', color: '#5A5375', marginTop: '8px' }}>
                  Ключ хранится у тебя в аккаунте. Оставь пустым — будет работать встроенный Bestie AI. Нажми «Save» выше, чтобы сохранить.
                </p>
              </>
            ) : (
              <div style={{ padding: '16px', borderRadius: '14px', background: 'rgba(155,127,255,0.06)', border: '1px solid rgba(155,127,255,0.2)' }}>
                <p style={{ fontSize: '13px', color: '#E8E0FF', lineHeight: 1.5, marginBottom: '10px' }}>
                  🤖 Подключи свой AI-ключ (Claude, OpenAI или Grok) и общайся с компаньоном без лимитов.
                </p>
                <a href="/plus" style={{ display: 'inline-block', padding: '8px 16px', borderRadius: '999px', background: 'linear-gradient(135deg, #9B7FFF, #7C5CFF)', color: '#fff', fontSize: '13px', fontWeight: 700, textDecoration: 'none' }}>
                  Get Bestie Plus — $8/mo →
                </a>
              </div>
            )}
          </div>
        </div>
        )}

        <button onClick={handleSave} disabled={saving} style={{ width: '100%', padding: '14px', borderRadius: '14px', fontSize: '15px', fontWeight: 600, background: saved ? 'rgba(52,211,153,0.15)' : 'linear-gradient(135deg, #D4AF37 0%, #B8960C 100%)', color: saved ? '#34D399' : 'var(--bg)', border: saved ? '1px solid rgba(52,211,153,0.3)' : 'none', cursor: 'pointer' }}>
          {saving ? 'Saving...' : saved ? '✓ Profile saved!' : 'Save all changes'}
        </button>
      </div>
    </div>
  )
}
