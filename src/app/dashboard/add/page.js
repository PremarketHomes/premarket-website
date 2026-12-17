'use client';

import { Suspense, useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../utils/authFetch';
import { useRequireAgent } from '../../hooks/useRequireAgent';
import { usePromoAvailability } from '../../hooks/usePromoAvailability';
import { db } from '../../firebase/clientApp';
import { useJsApiLoader } from '@react-google-maps/api';
import {
  collection,
  addDoc,
  doc,
  updateDoc,
  serverTimestamp,
  setDoc,
  getDoc,
  getDocs,
} from 'firebase/firestore';
import { enqueuePropertyUpload, enqueueManagedCreate, enqueueManagedVideoUpload, VIDEO_UPLOADS_AVAILABLE, VIDEO_UNAVAILABLE_MESSAGE } from '../../utils/mediaUploadManager';
import ImagePositioner from '../../components/ImagePositioner';
import { cropAreaToObjectPosition } from '../../utils/imageCrop';
import {
  DollarSign,
  Bed,
  Image as ImageIcon,
  Home,
  Check,
  X,
  ArrowLeft,
  ChevronRight,
  Bath,
  Car,
  Video,
  Building2,
  Search,
  Loader2,
  GripVertical,
} from 'lucide-react';
import { onSnapshot, query, where } from 'firebase/firestore';
import AgentSelector from '../../components/AgentSelector';
import AddressField from '../../components/AddressField';
import { validateAddressParts, displayAddressMatchesParts, importedStreet } from '../../utils/propertyAddress';
import { normalizeCountry, campaignCountryFields, currencyForCountry, labelCurrency } from '../../utils/campaignCountry';

// Structured address parts sent with a new campaign (only when they are valid and agree with the display address;
// otherwise nothing extra is sent and the display address is used exactly as before). `country`: the campaign's
// explicitly chosen country (Australia unless New Zealand was chosen).
function addressPayload(info, country) {
  if (!info?.streetNumber) return {};
  const check = normalizeCountry(country) === 'NZ' ? validateAddressParts(info, { country: 'NZ' }) : validateAddressParts(info);
  if (!check.ok || !displayAddressMatchesParts(info.formattedAddress, check.parts)) return {};
  return {
    ...check.parts,
    addressSource: info.addressSource || 'google',
    googlePlaceId: info.googlePlaceId || null,
    locationSource: info.locationSource || (info.location ? 'google-place' : 'none'),
  };
}
import AgentCombobox from '../components/AgentCombobox';
import AgentModal from '../../components/AgentModal';
import { pickNotificationUser } from '../../utils/notificationUser';
import { loginUrlForCurrentPage } from '../../utils/loginRedirect';

const STEPS = {
  ADDRESS: 1,
  TYPE: 2,
  PRICE: 3,
  DETAILS: 4,
  IMAGES: 5,
  TITLE: 6,
  TERMS: 7,
};

const STEP_LABELS = {
  [STEPS.ADDRESS]: 'Address',
  [STEPS.TYPE]: 'Property type',
  [STEPS.PRICE]: 'Expected price',
  [STEPS.DETAILS]: 'Details',
  [STEPS.IMAGES]: 'Media',
  [STEPS.TITLE]: 'Listing',
  [STEPS.TERMS]: 'Terms',
};

const homeTypes = ['House', 'Apartment', 'Villa', 'Townhouse', 'Acreage', 'Duplex', 'Land'];
const homeFeatures = [
  'Pool', 'Granny Flat', 'Solar', 'Air Conditioning',
  'Outdoor Entertainment Area', 'Garage / Secure Parking',
  'Study', 'Ensuite', 'Smart Home Features', 'Built-in Wardrobes',
];

const GMAPS_LIBRARIES = ['places'];

// Layout hint only: which selling-agent selector to reserve space for while
// /api/properties/managed/agents loads. Never grants anything; the server
// response alone decides the role, the agents and what can be submitted.
const ASSIGNABLE_ROLES = ['bso', 'officeAdmin'];
const assignableHintKey = (uid) => `premarket_add_assignable_role:${uid}`;
function readAssignableHint(uid) {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem(assignableHintKey(uid));
    return ASSIGNABLE_ROLES.includes(v) ? v : null;
  } catch {
    return null;
  }
}
function writeAssignableHint(uid, role) {
  if (!uid || typeof window === 'undefined') return;
  try {
    if (ASSIGNABLE_ROLES.includes(role)) window.localStorage.setItem(assignableHintKey(uid), role);
    else window.localStorage.removeItem(assignableHintKey(uid));
  } catch {
    // storage unavailable: the hint is a convenience only
  }
}

function PageSpinner() {
  return (
    <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-b-4 border-[#e38100]" />
    </div>
  );
}

// useSearchParams needs a Suspense boundary; the fallback matches the page's own loading spinner.
export default function AddPropertyPage() {
  return <Suspense fallback={<PageSpinner />}><AddPropertyInner /></Suspense>;
}

function AddPropertyInner() {
  useRequireAgent();
  const { user, userData, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const { isLoaded: mapsLoaded } = useJsApiLoader({
    id: 'gmaps-script',
    // Production key by default; a staging deployment sets NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to its own referrer-restricted key.
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || 'AIzaSyBbLrFWUU62O_by81ihAVKvye4bHA0sah8',
    libraries: GMAPS_LIBRARIES,
  });

  const [step, setStep] = useState(STEPS.ADDRESS);

  // The property's country: Australia unless New Zealand is chosen explicitly (the control above the address, or a
  // ?country=NZ link). Only a New Zealand campaign stores it (country + currency); Australian campaigns are unchanged.
  // New Zealand is offered only where it is switched on (NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED, off in production until
  // approved), or for a sponsored event campaign, whose country is fixed by the agent's participation (?country=NZ).
  // RETIRED (managed model): agents no longer build sponsored campaigns here. Premarket creates each Your Day campaign
  // from the agent's submitted listing, and the self-service route answers 410. The wizard is always the ordinary one,
  // whatever the link says; the event-mode branches below are inert and kept only until they are removed.
  const eventLink = false;
  const nzSwitchable = process.env.NEXT_PUBLIC_NZ_CAMPAIGNS_ENABLED === '1' && !eventLink;
  const [country, setCountry] = useState(() => (nzSwitchable || eventLink ? normalizeCountry(searchParams.get('country')) : 'AU'));

  // Property fields
  const [formattedAddress, setFormattedAddress] = useState('');
  // The confirmed address from AddressField (display address, parts, coordinates, where it came from).
  const [addressInfo, setAddressInfo] = useState({ valid: false });
  const handleAddressChange = (info) => {
    setAddressInfo(info);
    setFormattedAddress(info.valid ? info.formattedAddress || '' : '');
    setAddress(info.valid ? info.address || '' : '');
    setLocation(info.location || null);
  };
  // Changing the country starts the address again (an address is only ever checked against its own country's rules).
  const chooseCountry = (next) => {
    const c = normalizeCountry(next);
    if (c === country) return;
    setCountry(c);
    handleAddressChange({ valid: false });
  };
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState(null);
  const [type, setType] = useState(null);
  const [listingStatus, setListingStatus] = useState('premarket'); // 'premarket' or 'on-market'
  const [priceRaw, setPriceRaw] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [carSpaces, setCarSpaces] = useState('');
  const [squareFootage, setSquareFootage] = useState('');
  const [features, setFeatures] = useState({});
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [images, setImages] = useState([]);
  // CSS object-position string ("x% y%") for the cover photo, set via
  // the optional positioning step below — null until the agent uses it,
  // which is also what tells PropertyHero.js to fall back to its
  // existing centred default. Reset to null whenever the cover image
  // itself changes (removed/reordered away from index 0), since a
  // focal point chosen on one photo has no meaning on a different one.
  const [heroFocalPoint, setHeroFocalPoint] = useState(null);
  const [showHeroPositioner, setShowHeroPositioner] = useState(false);
  const [positioningHero, setPositioningHero] = useState(false);
  const [video, setVideo] = useState(null);
  const [showSuburbOnly, setShowSuburbOnly] = useState(false);

  // Terms state
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsText, setTermsText] = useState('');
  const [termsLoading, setTermsLoading] = useState(true);

  // Pricing disclosure state — fetched from the narrow public
  // pricing-info endpoint so this always matches the real configured
  // price/GST/terms rather than text that could silently drift out of
  // sync with settings/invoicing (which this page has no read access
  // to directly — see that endpoint's own comment). The initial value
  // here is a DISPLAY fallback only, shown while the real fetch is in
  // flight — it must never be trusted as a reason to allow submission;
  // pricingLoaded below is what actually gates the Submit button, so
  // a failed/slow lookup can never let an agent submit against a
  // number this page never actually confirmed with the server.
  const [pricingInfo, setPricingInfo] = useState({ pricePerListing: 200, gstRate: 0, paymentTermsDays: 14 });
  const [pricingLoaded, setPricingLoaded] = useState(false);
  const [pricingLoadFailed, setPricingLoadFailed] = useState(false);
  // Office retail pricing (display + terms only; billing is untouched).
  // 'unknown' until we know whether this agent's office shows a retail
  // price — the standard $ figure is never shown while it's unknown.
  const [retail, setRetail] = useState({ state: 'unknown', price: null, terms: '' });
  const [retailFailed, setRetailFailed] = useState(false);
  // True once the figure being shown has been confirmed by the server:
  // the office retail price, or the standard price for everyone else.
  const pricingReady = !retailFailed && (retail.state === 'retail' || (retail.state === 'none' && pricingLoaded));

  // UX state
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  // Managed (office admin / team creator) creation: who the campaign is FOR. '' = myself (existing flow).
  const [assignable, setAssignable] = useState({ role: null, agents: [] });
  const [ownerUid, setOwnerUid] = useState('');
  // Office admins may hand management to one of the office's BSOs ('' = they manage it themself). BSOs always manage what they create.
  const [managerUid, setManagerUid] = useState('');
  const isBsoCreator = assignable.role === 'bso';
  const [assignableLoaded, setAssignableLoaded] = useState(false);
  const [assignableFailed, setAssignableFailed] = useState(false);
  // Expected selector (from the BSO / Office "New Campaign" link, or the role last seen on this device), so the
  // selector's place is held from the first render instead of popping in above the address.
  const asParam = searchParams.get('as');
  const expectedRole = useMemo(
    () => (ASSIGNABLE_ROLES.includes(asParam) ? asParam : readAssignableHint(user?.uid)),
    [asParam, user?.uid],
  );
  const hasAssignable = assignable.agents.length > 0;
  const agentsPending = !assignableLoaded && !!expectedRole;
  const agentsUnavailable = assignableLoaded && assignableFailed && !!expectedRole;
  const selectorIsBso = hasAssignable ? isBsoCreator : expectedRole === 'bso';
  const managedRequestId = useRef(null);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  // Test campaign (Premarket's own testing): offered only when the server says this verified account may use it
  // (assignable.testCampaignAllowed), and only for a campaign created for a selling agent. The server re-checks.
  const [testCampaign, setTestCampaign] = useState(false);
  const testCampaignOffered = assignable.testCampaignAllowed === true && !!ownerUid;

  // Promo code (optional). Checked on Apply for the campaign's SELLING AGENT (the chosen agent when creating for someone,
  // otherwise me) and checked again by the server when the campaign is created. Applying reserves nothing.
  const PROMO_IDLE = { status: 'idle', code: '', message: '', agentName: null };
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState(PROMO_IDLE);
  const promoApplied = promo.status === 'applied';
  const ownPromoRequestId = useRef(null);
  const newRequestId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}-0000000000`).replace(/[^A-Za-z0-9-]/g, '');
  const clearPromo = () => { setPromo(PROMO_IDLE); managedRequestId.current = null; ownPromoRequestId.current = null; };

  // Your Day sponsored campaign (only where events are switched on: never in production until approved). Reached from
  // the agent's Your Day workspace (?event=yourday-2027&allocation=…). The server creates the campaign together with its
  // excluded billing record and its event attribution in one transaction; the agent pays nothing.
  const eventMode = eventLink;
  const eventAllocationId = eventMode ? (searchParams.get('allocation') || null) : null;
  const eventRequestId = useRef(null);
  // Hosted staging has no photo upload key: a staging-only button uses the site's own stock images instead.
  const stagingSamplePhotos = eventMode && process.env.NEXT_PUBLIC_PREMARKET_STAGING === '1';
  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code || promo.status === 'checking') return;
    managedRequestId.current = null; ownPromoRequestId.current = null;
    setPromo({ ...PROMO_IDLE, status: 'checking' });
    try {
      const res = await authFetch('/api/promo/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, ownerUid: ownerUid || null }) });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.ok) setPromo({ status: 'applied', code: out.code, message: out.message, agentName: ownerUid ? (out.agentName || null) : null });
      else setPromo({ ...PROMO_IDLE, status: 'error', message: out.message || out.error || 'The promo code could not be checked. Please try again.' });
    } catch {
      setPromo({ ...PROMO_IDLE, status: 'error', message: 'The promo code could not be checked. Please try again.' });
    }
  };
  // A redemption belongs to one selling agent: choosing a different agent clears an applied code.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPromo(PROMO_IDLE); ownPromoRequestId.current = null; }, [ownerUid]);
  // The promo field is shown only while some active promotion is available to the selling agent (agent, BSO and office
  // admin alike). The server answers yes/no and never reveals a code; every code is still fully validated server-side.
  const promoAvailable = usePromoAvailability({
    userUid: user?.uid, ownerUid, needsOwner: isBsoCreator, ready: assignableLoaded || assignableFailed,
  });
  useEffect(() => { if (!promoAvailable) { setPromo(PROMO_IDLE); setPromoInput(''); ownPromoRequestId.current = null; } }, [promoAvailable]);

  // Agent assignment state
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const [teamAgents, setTeamAgents] = useState([]);
  const [showAgentModal, setShowAgentModal] = useState(false);

  // AgentBox state
  const [agentboxConnected, setAgentboxConnected] = useState(false);
  const [showAgentboxPicker, setShowAgentboxPicker] = useState(false);
  const [abListings, setAbListings] = useState([]);
  const [abLoading, setAbLoading] = useState(false);
  const [abSearch, setAbSearch] = useState('');

  // Redirect if not logged in
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(loginUrlForCurrentPage());
    }
  }, [user, authLoading, router]);

  // Load terms and conditions from Firestore
  useEffect(() => {
    if (!user) return;
    if (retail.state === 'unknown') return;
    if (retail.state === 'retail') {
      setTermsText(retail.terms);
      setTermsLoading(false);
      return;
    }
    const loadTerms = async () => {
      setTermsLoading(true);
      try {
        const isAgent = userData?.agent === true;
        const termsDocId = isAgent ? 'addPropertyTermsAgent' : 'addPropertyTermsVendor';
        const termsSnap = await getDoc(doc(db, 'settings', termsDocId));
        if (termsSnap.exists()) {
          const body = termsSnap.data().body || '';
          setTermsText(body.replace(/\\n/g, '\n'));
        }
      } catch (err) {
        console.error('Error loading terms:', err);
      } finally {
        setTermsLoading(false);
      }
    };
    loadTerms();
  }, [user, userData?.agent, retail.state, retail.terms]);

  // Office agents may see a retail price and matching terms instead of
  // the standard ones. Resolved server-side; a failure for an office
  // member disables submission rather than falling back to the
  // standard figure.
  const loadRetailPricing = () => {
    setRetailFailed(false);
    authFetch('/api/agents/campaign-pricing')
      .then((res) => {
        if (!res.ok) throw new Error(`campaign-pricing returned ${res.status}`);
        return res.json();
      })
      .then((data) => {
        setRetail(data.retail
          ? { state: 'retail', price: data.price, payer: data.payer, terms: data.terms }
          : { state: 'none', price: null, terms: '' });
      })
      .catch((err) => {
        console.error('Error loading campaign pricing:', err);
        setRetailFailed(true);
      });
  };
  useEffect(() => {
    if (!user || authLoading) return;
    if (!userData?.officeId) {
      setRetail({ state: 'none', price: null, terms: '' });
      return;
    }
    loadRetailPricing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading, userData?.officeId]);

  // Fetch the current campaign fee/GST/payment-terms for the pricing
  // disclosure below — a narrow public endpoint, not a direct read of
  // settings/invoicing (which this page can't read at all). Falls
  // back to the known real defaults already set as this state's
  // initial value if the fetch fails, never a broken disclosure.
  useEffect(() => {
    fetch('/api/public/pricing-info')
      .then((res) => {
        if (!res.ok) throw new Error(`pricing-info returned ${res.status}`);
        return res.json();
      })
      .then((data) => {
        setPricingInfo((prev) => ({ ...prev, ...data }));
        setPricingLoaded(true);
      })
      .catch((err) => {
        console.error('Error loading pricing info:', err);
        // Deliberately do NOT fall back to treating the initial
        // display value as confirmed — pricingLoaded stays false, and
        // the Submit button below stays disabled until a real value
        // is confirmed or the agent retries. A silent fallback here
        // is exactly the "agent unknowingly incurs a charge" risk
        // this is meant to rule out.
        setPricingLoadFailed(true);
      });
  }, []);

  // Agents this user may create campaigns for (empty for ordinary agents, so nothing changes for them).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const uid = user.uid;
    authFetch('/api/properties/managed/agents')
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (cancelled) return;
        if (b?.agents) {
          setAssignable(b);
          writeAssignableHint(uid, b.agents.length > 0 ? b.role : null);
        } else {
          setAssignableFailed(true);
        }
      })
      .catch(() => { if (!cancelled) setAssignableFailed(true); })
      .finally(() => { if (!cancelled) setAssignableLoaded(true); });
    return () => { cancelled = true; };
  }, [user]);

  // Fetch team agents
  useEffect(() => {
    if (!user) return;
    const fetchAgents = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'agents'), where('userId', '==', user.uid)));
        setTeamAgents(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } catch (err) {
        console.error('Error fetching agents:', err);
      }
    };
    fetchAgents();
  }, [user]);

  // Listen for AgentBox integration status
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) {
        const ab = snap.data()?.integrations?.agentbox;
        setAgentboxConnected(ab?.status === 'connected');
      }
    });
    return () => unsub();
  }, [user]);

  // Fetch AgentBox listings when picker is opened
  useEffect(() => {
    if (!showAgentboxPicker || !user || abListings.length > 0) return;
    setAbLoading(true);
    fetch(`/api/integrations/agentbox/listings?uid=${user.uid}&limit=100`)
      .then((res) => res.json())
      .then((data) => setAbListings(data.listings || []))
      .catch((err) => console.error('Failed to fetch AgentBox listings:', err))
      .finally(() => setAbLoading(false));
  }, [showAgentboxPicker, user]);

  const filteredAbListings = abListings.filter((l) => {
    if (!abSearch) return true;
    const q = abSearch.toLowerCase();
    const addr = [l.streetNumber, l.streetName, l.unitNumber, l.suburb, l.state].filter(Boolean).join(' ').toLowerCase();
    return addr.includes(q);
  });

  const handleSelectAgentboxListing = (listing) => {
    const street = importedStreet(listing);
    const suburb = listing.suburb || '';
    const state = listing.state || '';
    const postcode = listing.postcode || '';
    const full = [street, suburb, state, postcode].filter(Boolean).join(', ');
    const area = [suburb, state].filter(Boolean).join(' ');

    setFormattedAddress(full);
    setAddress(area);
    if (listing.latitude && listing.longitude) {
      setLocation({ latitude: listing.latitude, longitude: listing.longitude });
    }
    // Keep the address step in step with the imported listing (its parts are sent only if they validate).
    setAddressInfo({
      formattedAddress: full, address: area,
      location: listing.latitude && listing.longitude ? { latitude: listing.latitude, longitude: listing.longitude } : null,
      locationSource: listing.latitude && listing.longitude ? 'agentbox' : 'none',
      unitNumber: listing.unitNumber || '', streetNumber: listing.streetNumber || '', streetName: listing.streetName || '',
      suburb, state, postcode, addressSource: 'agentbox', valid: !!full, needsConfirmation: false,
    });

    // Pre-fill other fields
    const typeMap = { house: 1, apartment: 2, unit: 2, flat: 2, villa: 3, townhouse: 4, terrace: 4, duplex: 4, acreage: 5, land: 5, rural: 5 };
    const abType = (listing.type || '').toLowerCase();
    if (typeMap[abType]) setType(typeMap[abType]);

    let price = listing.price || listing.searchPrice || '';
    if (typeof price === 'string') price = price.replace(/[^0-9.]/g, '');
    if (parseFloat(price)) setPriceRaw(String(Math.round(parseFloat(price))));

    if (listing.bedrooms) setBedrooms(String(listing.bedrooms));
    if (listing.bathrooms) setBathrooms(String(listing.bathrooms));
    if (listing.carSpaces || listing.garages) setCarSpaces(String(listing.carSpaces || listing.garages));
    if (listing.landArea) setSquareFootage(String(listing.landArea));

    if (listing.headline || listing.title) setTitle(listing.headline || listing.title);
    if (listing.description) setDescription(listing.description);

    // Map features
    const featureMap = {};
    if (listing.pool) featureMap['Pool'] = true;
    if (listing.airConditioning) featureMap['Air Conditioning'] = true;
    if (listing.garage || listing.carSpaces > 0) featureMap['Garage / Secure Parking'] = true;
    setFeatures(featureMap);

    // Pre-fill images from URLs
    const imageUrls = (listing.images || listing.photos || [])
      .map((img) => (typeof img === 'string' ? img : img?.url || img?.original || img?.large || img?.medium || ''))
      .filter(Boolean);
    if (imageUrls.length > 0) setImages(imageUrls);

    setShowAgentboxPicker(false);
    setAbSearch('');
  };

  // Revoke object URLs on unmount only (not on every reorder)
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(() => {
    return () => {
      imagesRef.current.forEach((f) => {
        if (typeof f !== 'string' && f?.preview) URL.revokeObjectURL(f.preview);
      });
    };
  }, []);

  const videoPreviewUrl = useMemo(() => {
    if (!video) return null;
    return URL.createObjectURL(video);
  }, [video]);

  const formattedPrice = useMemo(() => {
    if (!priceRaw) return '';
    try {
      // Same "$" format for both countries; a New Zealand campaign names its currency ("NZ$750,000").
      return labelCurrency(Intl.NumberFormat('en-AU', {
        style: 'currency',
        currency: 'AUD',
        maximumFractionDigits: 0,
      }).format(Number(priceRaw)), currencyForCountry(country));
    } catch {
      return '';
    }
  }, [priceRaw, country]);

  const [mediaDragging, setMediaDragging] = useState(false);

  const handleMediaUpload = (e) => {
    const files = Array.from(e.target.files || []);
    processMediaFiles(files);
  };

  const processMediaFiles = (files) => {
    setMediaError(null);
    const allowedVideoExts = ['.mp4', '.mov', '.webm', '.m4v'];
    const imageFiles = [];
    let videoFile = null;

    for (const f of files) {
      const ext = (f.name || '').toLowerCase().replace(/.*(\.\w+)$/, '$1');
      const isVideo = f.type.startsWith('video/') || allowedVideoExts.includes(ext);
      const isImage = f.type.startsWith('image/') || ext === '.heic' || ext === '.heif';

      if (isVideo) {
        if (!VIDEO_UPLOADS_AVAILABLE) {
          setMediaError(VIDEO_UNAVAILABLE_MESSAGE);
          continue;
        }
        if (f.size > 500 * 1024 * 1024) {
          setMediaError('Video file exceeds 500MB limit. Please choose a smaller file.');
          continue;
        }
        if (!allowedVideoExts.includes(ext)) {
          setMediaError(`Unsupported video format "${ext}". Please use MP4, MOV, WebM, or M4V.`);
          continue;
        }
        videoFile = f;
      } else if (isImage) {
        try {
          f.preview = URL.createObjectURL(f);
        } catch {
          f.preview = null;
        }
        imageFiles.push(f);
      }
    }

    if (imageFiles.length) setImages((prev) => [...prev, ...imageFiles]);
    if (videoFile) setVideo(videoFile);
  };

  const handleMediaDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setMediaDragging(false);
    processMediaFiles(Array.from(e.dataTransfer.files));
  };

  const removeImage = (index) => {
    // Any reordering of the cover photo invalidates a previously-chosen
    // focal point — it was framed for whichever photo used to be first.
    if (index === 0) setHeroFocalPoint(null);
    setImages((prev) => {
      const newImages = [...prev];
      const removed = newImages.splice(index, 1)[0];
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      return newImages;
    });
  };

  const removeVideo = () => {
    setVideo(null);
  };

  const reorderImages = (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return;
    // A previously-chosen focal point was framed for whatever photo
    // used to be at index 0 — if the cover photo itself is changing,
    // that framing no longer applies to whatever's now in that slot.
    if (fromIndex === 0 || toIndex === 0) setHeroFocalPoint(null);
    setImages(prev => {
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  };

  // No upload or re-encode here — zoom is locked at 1 in the positioner
  // itself (see the ImagePositioner call below), so this only ever
  // records a focal point on the original file, never a crop. Stored on
  // the property as a ready CSS object-position value; applied by
  // PropertyHero.js via SmartPropertyImage's existing object-fit logic.
  const handleHeroPositionerSave = ({ croppedArea }) => {
    setPositioningHero(true);
    setHeroFocalPoint(cropAreaToObjectPosition(croppedArea));
    setPositioningHero(false);
    setShowHeroPositioner(false);
  };

  const toggleFeature = (feature) => {
    setFeatures((prev) => ({ ...prev, [feature]: !prev[feature] }));
  };

  // Validation
  const validateStep = () => {
    const newErrors = {};

    if (step === STEPS.ADDRESS) {
      if (agentsPending) {
        newErrors.step = 'Agents are still loading. One moment.';
      } else if (isBsoCreator && !ownerUid) {
        newErrors.step = 'Choose the selling agent for this campaign.';
      } else if (addressInfo.needsConfirmation) {
        newErrors.step = 'Please confirm which address is correct.';
      } else if (!addressInfo.valid || !formattedAddress || !address) {
        newErrors.step = 'Choose the address from the suggestions, or enter it manually.';
      }
    }
    if (step === STEPS.TYPE && !type) {
      newErrors.step = 'Please select a property type.';
    }
    if (step === STEPS.PRICE && !priceRaw) {
      newErrors.step = 'Please enter an expected price.';
    }
    if (step === STEPS.DETAILS) {
      if (!bedrooms || !bathrooms || !carSpaces) {
        newErrors.step = 'Please add bedrooms, bathrooms and car spaces.';
      }
    }
    if (step === STEPS.IMAGES && images.length === 0) {
      newErrors.step = 'Please upload at least one image.';
    }
    if (step === STEPS.TITLE && !title.trim()) {
      newErrors.step = 'Please enter a title for the listing.';
    }
    if (step === STEPS.TERMS && !termsAccepted) {
      newErrors.step = 'Please accept the terms and conditions to continue.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const onNext = () => {
    setErrors({});
    if (!validateStep()) return;
    setStep((s) => s + 1);
  };

  const onBack = () => {
    if (step > STEPS.ADDRESS) {
      setErrors({});
      setStep((s) => s - 1);
    }
  };

  // Submit
  const handleSubmit = async () => {
    setErrors({});
    if (!termsAccepted) {
      setErrors({ step: 'Please accept the terms and conditions to continue.' });
      return;
    }
    // Server-side enforcement, not just the disabled button below —
    // a pricing lookup that never actually confirmed a real value
    // must never let a submission (and its charge) through, no
    // matter how the button's disabled state was reached.
    if (!eventMode && !pricingReady) {
      setErrors({ step: 'Unable to confirm current pricing. Please wait a moment or refresh the page before submitting.' });
      return;
    }
    if (!user) return;

    if (eventMode) {
      // The selling agent creates their own sponsored campaign (the place is theirs). Same property fields as below.
      if (ownerUid) {
        setErrors({ step: 'A sponsored Your Day campaign is created by the selling agent from their own Your Day workspace.' });
        return;
      }
      try {
        setIsSubmitting(true);
        const existingUrls = images.filter((img) => typeof img === 'string');
        const imageFiles = images.filter((img) => typeof img !== 'string');
        if (!eventRequestId.current) eventRequestId.current = newRequestId();
        const res = await authFetch('/api/events/yourday-2027/campaigns', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: eventRequestId.current, allocationId: eventAllocationId, acceptTerms: termsAccepted,
            agentId: selectedAgentId || null, pendingPhotos: imageFiles.length,
            input: {
              address, formattedAddress, ...addressPayload(addressInfo, country), ...campaignCountryFields(country), bathrooms, bedrooms, carSpaces, description, imageUrls: existingUrls,
              ...(heroFocalPoint ? { heroFocalPoint } : {}),
              features: Object.keys(features).filter((f) => features[f]),
              location, price: priceRaw, squareFootage, title, propertyType: type, listingStatus, showSuburbOnly,
            },
          }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrors({ step: out.error || 'The sponsored campaign could not be created. Please try again.' });
          setIsSubmitting(false);
          return;
        }
        if (imageFiles.length > 0 || video) {
          enqueuePropertyUpload({ propertyId: out.propertyId, userId: user.uid, label: `Media for ${formattedAddress || address || 'new campaign'}`, files: [...imageFiles], video });
        }
        router.push('/dashboard/yourday?created=1');
      } catch (err) {
        console.error('Sponsored campaign submit failed:', err);
        setErrors({ step: 'Something went wrong. Please try again.' });
        setIsSubmitting(false);
      }
      return;
    }

    if (ownerUid) {
      // Office admin / BSO creating FOR the selling agent: the server checks authority, makes the selling agent the owner
      // and records the managing user. Photos go through the existing image upload first.
      // A BSO uploads the whole campaign, video included (it is attached once the campaign exists). Office admins: photos only.
      if (video && !isBsoCreator) {
        setErrors({ step: 'Video cannot be added when creating a campaign for another agent. Remove it, and the agent can add it later.' });
        return;
      }
      try {
        setIsSubmitting(true);
        if (!managedRequestId.current) managedRequestId.current = (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}-0000000000`).replace(/[^A-Za-z0-9-]/g, '');
        // Photos upload through the background manager (keeps running if you leave this page; resumable; the campaign is
        // only created after every photo has uploaded, and the idempotent requestId prevents a duplicate on retry).
        const redirectTo = assignable.role === 'officeAdmin' ? '/dashboard/office/campaigns?created=1' : '/dashboard?created=1'; // a BSO's campaigns are on their Dashboard
        const job = await enqueueManagedCreate({
          userId: user.uid, label: `New campaign: ${formattedAddress || address || 'property'}`, requestId: managedRequestId.current, redirectTo,
          images,
          payload: {
            ownerUid, acceptTerms: termsAccepted, managerUid: assignable.role === 'officeAdmin' ? (managerUid || null) : null,
            ...(testCampaign && testCampaignOffered ? { testCampaign: true } : {}),
            ...(promoApplied && !testCampaign ? { promoCode: promo.code } : {}),
            property: {
              address, formattedAddress, ...addressPayload(addressInfo, country), ...campaignCountryFields(country), bathrooms, bedrooms, carSpaces, description,
              ...(heroFocalPoint ? { heroFocalPoint } : {}),
              features: Object.keys(features).filter((f) => features[f]),
              location, price: priceRaw, squareFootage, title, propertyType: type, listingStatus, showSuburbOnly,
            },
          },
        });
        if (job.status === 'interrupted') {
          setErrors({ step: 'The photos did not finish uploading, so the campaign has not been created yet. Press Resume in the upload box at the bottom of the screen, or try again.' });
          setIsSubmitting(false);
          return;
        }
        if (job.status === 'error') throw new Error(job.message || 'The campaign could not be created.');
        if (video && isBsoCreator) {
          if (job.propertyId) {
            // Background, resumable: uploaded like an agent's own video, then attached through the server.
            await enqueueManagedVideoUpload({ propertyId: job.propertyId, userId: user.uid, label: `Video for ${formattedAddress || address || 'campaign'}`, video });
          } else {
            console.error('Managed create returned no campaign id; video not attached');
          }
        }
        if (mountedRef.current) router.push(redirectTo);
      } catch (err) {
        console.error('Managed submit failed:', err);
        setErrors({ step: err.message || 'Something went wrong. Please try again.' });
        setIsSubmitting(false);
      }
      return;
    }

    try {
      setIsSubmitting(true);

      // Separate pre-existing URLs (from AgentBox) and files that need uploading
      const existingUrls = images.filter((img) => typeof img === 'string');
      const imageFiles = images.filter((img) => typeof img !== 'string');
      const needsUpload = imageFiles.length > 0;

      // With a promo code the campaign is created by the server, together with its excluded billing record and the
      // redemption (one transaction). The same requestId is reused on a retry, so a lost response or a second click can
      // never create a second campaign or redemption. Photos then upload exactly as below.
      if (promoApplied) {
        if (!ownPromoRequestId.current) ownPromoRequestId.current = newRequestId();
        const res = await authFetch('/api/properties/promo-create', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: ownPromoRequestId.current, promoCode: promo.code, acceptTerms: termsAccepted,
            agentId: selectedAgentId || null, pendingPhotos: imageFiles.length,
            property: {
              address, formattedAddress, ...addressPayload(addressInfo, country), ...campaignCountryFields(country), bathrooms, bedrooms, carSpaces, description, imageUrls: existingUrls,
              ...(heroFocalPoint ? { heroFocalPoint } : {}),
              features: Object.keys(features).filter((f) => features[f]),
              location, price: priceRaw, squareFootage, title, propertyType: type, listingStatus, showSuburbOnly,
            },
          }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          const message = out.error || 'The campaign could not be created. Please try again.';
          if (res.status === 409 || res.status === 403 || (res.status === 400 && /promo|expired/i.test(message))) setPromo({ ...PROMO_IDLE, status: 'error', message });
          setErrors({ step: message });
          setIsSubmitting(false);
          return;
        }
        if (needsUpload || video) {
          enqueuePropertyUpload({ propertyId: out.propertyId, userId: user.uid, label: `Media for ${formattedAddress || address || 'new campaign'}`, files: [...imageFiles], video });
        }
        router.push('/dashboard?created=1');
        return;
      }

      // Save property metadata immediately (no media yet)
      const propertyData = {
        address,
        formattedAddress,
        bathrooms,
        bedrooms,
        carSpaces,
        createdAt: serverTimestamp(),
        description,
        imageUrls: existingUrls,
        ...(heroFocalPoint ? { heroFocalPoint } : {}),
        imageUploadProgress: needsUpload
          ? { uploaded: 0, total: imageFiles.length, inProgress: true }
          : { uploaded: existingUrls.length, total: existingUrls.length, inProgress: false },
        features: Object.keys(features).filter((f) => features[f]),
        location,
        offPlan: false,
        postcode: '',
        ...addressPayload(addressInfo, country), // unit, street, suburb, state and postcode (fills postcode) when they validate
        ...campaignCountryFields(country), // New Zealand only: country 'NZ' + currency 'NZD' (nothing for Australia)
        priceHistory: [],
        price: priceRaw,
        toPrice: null,
        showPriceRange: false,
        squareFootage,
        title,
        active: true,
        visibility: false,
        acceptingOffers: true,
        campaignId: 'FqMZd0mWlNlSBl66s7BN',
        // The "how eager are you to sell" question was removed from this
        // flow. Kept as null so new properties keep the same shape; every
        // reader (PHI scoring, CRM) already treats null as "not set".
        isEager: null,
        clientName: null,
        clientEmail: null,
        clientPhone: null,
        propertyType: type,
        listingStatus,
        showSuburbOnly,
        wantsPremiumListing: false,
        agent: true,
        vendorUploaded: true,
        agentManaged: true,
        userId: user.uid,
        agentId: selectedAgentId || null,
        agentName: selectedAgentId ? (teamAgents.find(a => a.id === selectedAgentId)?.name || null) : null,
        agentAvatar: selectedAgentId ? (teamAgents.find(a => a.id === selectedAgentId)?.avatar || null) : null,
        stats: { views: 0 },
        termsAcceptedAt: serverTimestamp(),
      };

      const docRef = await addDoc(collection(db, 'properties'), propertyData);
      const propertyId = docRef.id;
      await setDoc(doc(db, 'draftProperties', propertyId), { ...propertyData, override: true });

      // Records the $200 agency charge for this property, the moment
      // it's created (its private buyer link is live from this same
      // instant — see billingService.js's own comment for why this
      // isn't gated on the visibility toggle). Best-effort: if this
      // call fails for any reason, the property is still fully usable
      // and is NOT left permanently unbilled — the monthly invoice-run
      // engine sweeps for exactly this before every run and records it
      // then instead. Never blocks the redirect below.
      authFetch(`/api/properties/${propertyId}/record-charge`, { method: 'POST' }).catch((err) => {
        console.error('Failed to record property charge (will be caught by the monthly run instead):', err);
      });

      // Create notification
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      await addDoc(collection(db, 'notifications'), {
        property: propertyData,
        createdAt: new Date(),
        read: false,
        type: 'newProspect',
        user: pickNotificationUser(userSnap.data(), user.uid),
      });

      // Kick off media upload in background — don't await (only for files, not URLs)
      if (needsUpload || video) {
        const filesCopy = [...imageFiles];
        const videoCopy = video;
        enqueuePropertyUpload({ propertyId, userId: user.uid, label: `Media for ${formattedAddress || address || 'new campaign'}`, files: filesCopy, video: videoCopy });
      }

      // Redirect immediately with success flag
      router.push('/dashboard?created=1');
    } catch (err) {
      console.error('Submit failed:', err);
      setErrors({ step: 'Something went wrong. Please try again.' });
      setIsSubmitting(false);
    }
  };

  if (authLoading) return <PageSpinner />;

  if (!user) return null;

  const totalSteps = Object.keys(STEPS).length;
  const progressPercent = (step / totalSteps) * 100;

  return (
    <div className="min-h-screen bg-[#faf9f7] flex flex-col">
      {/* Header */}
      <div className="bg-[#faf9f7]/95 backdrop-blur border-b border-stone-200 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-5 sm:px-8 pt-5 pb-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => step === STEPS.ADDRESS ? router.push('/dashboard') : onBack()}
                aria-label={step === STEPS.ADDRESS ? 'Back to dashboard' : 'Previous step'}
                className="-ml-2 p-2 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100/70 transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.16em] text-stone-400">Add property</p>
                <h1 className="font-serif text-[17px] leading-snug text-stone-900 truncate">{STEP_LABELS[step]}</h1>
              </div>
            </div>
            <div className="flex items-center gap-4 flex-shrink-0">
              <p className="text-xs text-stone-500 tabular-nums">Step {step} of {totalSteps}</p>
              <button
                onClick={() => router.push('/dashboard')}
                aria-label="Close and return to dashboard"
                className="p-2 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100/70 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Progress */}
          <div className="mt-4 w-full h-px bg-stone-200 relative" role="progressbar" aria-valuemin={1} aria-valuemax={totalSteps} aria-valuenow={step}>
            <motion.div
              className="absolute left-0 top-[-0.5px] h-[2px] bg-[#e38100]"
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 max-w-2xl mx-auto w-full px-5 sm:px-8 py-10 sm:py-14">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
          >
            {/* Step 1: Address */}
            {step === STEPS.ADDRESS && (
              <div className="">
                {/* Shown when the server says the user may create for others (assignable.agents.length > 0). While that
                    answer is loading and a selector is expected, the same box is held in place, disabled. */}
                {(hasAssignable || agentsPending || agentsUnavailable) && (
                  <div className="mb-8 rounded-md border border-stone-200 bg-white p-4">
                    <label htmlFor="campaign-for" className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Selling agent</label>
                    {hasAssignable && isBsoCreator ? (
                      <AgentCombobox
                        id="campaign-for"
                        agents={assignable.agents}
                        value={ownerUid}
                        onChange={(uid) => { setOwnerUid(uid); managedRequestId.current = null; }}
                      />
                    ) : hasAssignable ? (
                      <select
                        id="campaign-for"
                        value={ownerUid}
                        onChange={(e) => { setOwnerUid(e.target.value); managedRequestId.current = null; }}
                        className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white text-stone-900 outline-none focus:border-stone-500"
                      >
                        <option value="">{isBsoCreator ? 'Choose the selling agent…' : 'Myself'}</option>
                        {assignable.agents.map((a) => (
                          <option key={a.uid} value={a.uid}>{a.name || a.email}{a.loginStatus === 'invited' ? ' (not logged in yet)' : ''}</option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id="campaign-for"
                        value=""
                        disabled
                        aria-busy={agentsPending}
                        onChange={() => {}}
                        className="w-full px-4 py-3 rounded-md border border-stone-200 bg-stone-50 text-stone-400 outline-none"
                      >
                        <option value="">{agentsPending ? 'Loading agents…' : 'Agents unavailable'}</option>
                      </select>
                    )}
                    <p className="text-xs text-stone-500 mt-2">
                      {agentsUnavailable
                        ? "Couldn't load your office's agents. Reload the page to try again."
                        : selectorIsBso
                        ? "Search and select the agent you're creating this campaign for. The selected agent will appear on the property listing. You'll manage the campaign on their behalf."
                        : ownerUid
                        ? "Buyers will see the selling agent's name, photo and phone. The campaign belongs to the selling agent and appears on their dashboard; you are recorded as the creator. Photos only: the agent can add a video later. Billing follows the agent's existing billing arrangement."
                        : 'You can create campaigns for any agent in your office.'}
                    </p>
                    {ownerUid && assignable.role === 'officeAdmin' && (assignable.bsos || []).length > 0 && (
                      <div className="mt-4">
                        <label htmlFor="campaign-manager" className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Managed by</label>
                        <select
                          id="campaign-manager"
                          value={managerUid}
                          onChange={(e) => setManagerUid(e.target.value)}
                          className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white text-stone-900 outline-none focus:border-stone-500"
                        >
                          <option value="">Me</option>
                          {assignable.bsos.map((b) => <option key={b.uid} value={b.uid}>{b.name} (BSO)</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                )}
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Where is the property?</h2>
                <p className="text-[15px] text-stone-500 mb-8">Start typing and select from the suggestions, or enter it manually.</p>

                {/* The property's country: Australia unless New Zealand is chosen here (or by a ?country=NZ link). */}
                {eventMode && (
                  <p className="mb-3 text-right text-xs text-stone-500" data-testid="property-country-fixed">
                    Sponsored Your Day campaign · {country === 'NZ' ? 'New Zealand' : 'Australian'} property
                  </p>
                )}
                {nzSwitchable && (
                <div className="mb-3 flex flex-wrap items-center justify-end gap-2 text-xs text-stone-500" role="group" aria-label="Property country" data-testid="property-country">
                  <span>Property in New Zealand?</span>
                  <span className="inline-flex rounded-md border border-stone-300 overflow-hidden">
                    {[['AU', 'Australia'], ['NZ', 'New Zealand']].map(([c, label]) => (
                      <button key={c} type="button" aria-pressed={country === c} onClick={() => chooseCountry(c)}
                        className={`px-2.5 py-1 transition-colors ${country === c ? 'bg-stone-900 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}>
                        {label}
                      </button>
                    ))}
                  </span>
                </div>
                )}

                {/* Google suggestions assist; manual entry, unit numbers and conflict checks: components/AddressField.js */}
                <AddressField mapsLoaded={mapsLoaded} value={addressInfo} onChange={handleAddressChange} idPrefix="add-address" country={country} key={country} />

                {/* Show Address Toggle */}
                {address && (
                  <div className="mt-6 flex items-center justify-between p-4 bg-stone-50 rounded-md border border-stone-200">
                    <div>
                      <p className="text-sm font-medium text-stone-700">Hide street address</p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {showSuburbOnly
                          ? `Buyers will only see "${address}" — map will be hidden`
                          : 'Full address and map will be visible to buyers'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSuburbOnly(!showSuburbOnly)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showSuburbOnly ? 'bg-[#e38100]' : 'bg-stone-300'}`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${showSuburbOnly ? 'translate-x-6' : 'translate-x-1'}`}
                      />
                    </button>
                  </div>
                )}

                {/* AgentBox option */}
                {agentboxConnected && (
                  <div className="mt-6 pt-6 border-t border-stone-200">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="flex-1 h-px bg-stone-200" />
                      <span className="text-xs font-medium text-stone-400 uppercase">or</span>
                      <div className="flex-1 h-px bg-stone-200" />
                    </div>
                    <button
                      onClick={() => setShowAgentboxPicker(true)}
                      type="button"
                      className="w-full flex items-center gap-4 px-5 py-4 rounded-md border border-stone-200 hover:border-stone-400 hover:bg-stone-100/50 transition-all group"
                    >
                      <div className="w-10 h-10 bg-stone-900 rounded-md flex items-center justify-center flex-shrink-0">
                        <Building2 className="w-5 h-5 text-white" />
                      </div>
                      <div className="text-left flex-1">
                        <p className="text-sm font-medium text-stone-900 group-hover:text-[#e38100] transition-colors">Find property via Agentbox</p>
                        <p className="text-xs text-stone-500">Import address and details from your CRM listings</p>
                      </div>
                      <ChevronRight className="w-5 h-5 text-stone-300 group-hover:text-stone-500 transition-colors" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* AgentBox Picker Modal */}
            <AnimatePresence>
              {showAgentboxPicker && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
                  onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAgentboxPicker(false); }}
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                    className="bg-white rounded-md w-full max-w-2xl max-h-[80vh] flex flex-col shadow-xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between p-5 border-b border-stone-200 flex-shrink-0">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-stone-900 rounded-md flex items-center justify-center">
                          <Building2 className="w-4.5 h-4.5 text-white" />
                        </div>
                        <div>
                          <h2 className="font-serif text-lg text-stone-900">Select from Agentbox</h2>
                          <p className="text-xs text-stone-500">{abListings.length} listings available</p>
                        </div>
                      </div>
                      <button onClick={() => setShowAgentboxPicker(false)} className="p-2 hover:bg-stone-100 rounded-md transition-colors">
                        <X className="w-5 h-5 text-stone-400" />
                      </button>
                    </div>

                    {/* Search */}
                    <div className="px-5 py-3 border-b border-stone-100 flex-shrink-0">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
                        <input
                          type="text"
                          value={abSearch}
                          onChange={(e) => setAbSearch(e.target.value)}
                          placeholder="Search by address or suburb..."
                          className="w-full pl-10 pr-4 py-2.5 border border-stone-300 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-[#e38100]/30 focus:border-[#e38100] bg-white transition-colors"
                        />
                      </div>
                    </div>

                    {/* Listings */}
                    <div className="flex-1 overflow-y-auto p-3">
                      {abLoading ? (
                        <div className="flex items-center justify-center py-16">
                          <Loader2 className="w-6 h-6 animate-spin text-[#e38100]" />
                        </div>
                      ) : filteredAbListings.length === 0 ? (
                        <div className="text-center py-16">
                          <Home className="w-10 h-10 text-stone-200 mx-auto mb-3" />
                          <p className="text-sm text-stone-500">{abSearch ? 'No listings match your search' : 'No listings found'}</p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {filteredAbListings.map((listing) => {
                            const street = importedStreet(listing);
                            const fullAddr = [street, listing.suburb, listing.state].filter(Boolean).join(', ');
                            const imgArr = listing.images || listing.photos || [];
                            const imgUrl = imgArr[0]?.url || imgArr[0]?.original || imgArr[0]?.medium || (typeof imgArr[0] === 'string' ? imgArr[0] : null);
                            const price = listing.displayPrice || (listing.price ? `$${Number(listing.price).toLocaleString('en-AU')}` : '');

                            return (
                              <button
                                key={listing.id}
                                onClick={() => handleSelectAgentboxListing(listing)}
                                className="w-full flex items-center gap-4 p-3 rounded-md border border-stone-100 hover:border-stone-400 hover:bg-stone-100/50 transition-all text-left group"
                              >
                                <div className="w-16 h-16 bg-stone-100 rounded-md overflow-hidden flex-shrink-0">
                                  {imgUrl ? (
                                    <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <Home className="w-6 h-6 text-stone-300" />
                                    </div>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-stone-900 truncate group-hover:text-[#e38100] transition-colors">{fullAddr}</p>
                                  <div className="flex items-center gap-3 mt-1 text-xs text-stone-500">
                                    {price && <span className="font-semibold text-stone-700">{price}</span>}
                                    {listing.bedrooms != null && <span className="flex items-center gap-0.5"><Bed className="w-3 h-3" />{listing.bedrooms}</span>}
                                    {listing.bathrooms != null && <span className="flex items-center gap-0.5"><Bath className="w-3 h-3" />{listing.bathrooms}</span>}
                                    {(listing.carSpaces != null || listing.garages != null) && <span className="flex items-center gap-0.5"><Car className="w-3 h-3" />{listing.carSpaces || listing.garages}</span>}
                                    {listing.type && <span className="text-stone-400">{listing.type}</span>}
                                  </div>
                                </div>
                                {listing._imported && (
                                  <span className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider bg-stone-100 text-stone-600 rounded-sm flex-shrink-0">Imported</span>
                                )}
                                <ChevronRight className="w-4 h-4 text-stone-300 group-hover:text-stone-500 flex-shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Step 2: Type */}
            {step === STEPS.TYPE && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Property type</h2>
                <p className="text-[15px] text-stone-500 mb-6">Choose the one that fits best.</p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {homeTypes.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => setType(idx + 1)}
                      className={`px-3 py-3 rounded-md text-[15px] font-medium transition-colors border ${
                        type === idx + 1
                          ? 'bg-[#e38100] text-white border-[#e38100]'
                          : 'bg-white text-stone-700 border-stone-300 hover:border-stone-400'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>

                {/* Listing status — the second required choice on this step */}
                <div className="mt-8 pt-7 border-t border-stone-200">
                  <h3 className="font-serif text-xl text-stone-900 mb-1">Is this property on the market?</h3>
                  <p className="text-sm text-stone-500 mb-4">Select one.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Listing status">
                    {[
                      { value: 'premarket', title: 'Pre-Market', desc: 'Not yet publicly listed. Collect buyer opinions to validate pricing.' },
                      { value: 'on-market', title: 'On Market', desc: 'Currently listed. Collect buyer opinions alongside your campaign.' },
                    ].map((opt) => {
                      const selected = listingStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setListingStatus(opt.value)}
                          className={`text-left p-4 rounded-md border transition-colors ${
                            selected
                              ? 'bg-white border-[#e38100] ring-1 ring-[#e38100]'
                              : 'bg-white border-stone-300 hover:border-stone-400'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${selected ? 'border-[#e38100]' : 'border-stone-400'}`}>
                              {selected && <span className="h-2 w-2 rounded-full bg-[#e38100]" />}
                            </span>
                            <span className="text-[15px] font-medium text-stone-900">{opt.title}</span>
                          </span>
                          <span className="mt-1.5 block pl-7 text-xs leading-relaxed text-stone-500">{opt.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Price */}
            {step === STEPS.PRICE && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Expected price</h2>
                <p className="text-[15px] text-stone-500 mb-8">Give us a ballpark figure.</p>

                <div className="relative">
                  {/* New Zealand prices already read "NZ$…", so no separate dollar sign there. */}
                  {country !== 'NZ' && <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 w-6 h-6 text-stone-400" />}
                  <input
                    type="text"
                    placeholder={country === 'NZ' ? 'NZ$750,000' : '750,000'}
                    value={formattedPrice}
                    onChange={(e) => {
                      const numeric = (e.target.value || '').replace(/\D/g, '');
                      setPriceRaw(numeric);
                    }}
                    className={`w-full ${country === 'NZ' ? 'pl-4' : 'pl-12'} pr-4 py-4 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-2xl font-semibold`}
                  />
                </div>
              </div>
            )}

            {/* Step 4: Details */}
            {step === STEPS.DETAILS && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Property details</h2>
                <p className="text-[15px] text-stone-500 mb-8">The basic details.</p>

                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Bedrooms</label>
                      <input
                        type="number"
                        placeholder="3"
                        value={bedrooms}
                        onChange={(e) => setBedrooms(e.target.value)}
                        className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Bathrooms</label>
                      <input
                        type="number"
                        placeholder="2"
                        value={bathrooms}
                        onChange={(e) => setBathrooms(e.target.value)}
                        className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Car Spaces</label>
                      <input
                        type="number"
                        placeholder="2"
                        value={carSpaces}
                        onChange={(e) => setCarSpaces(e.target.value)}
                        className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Land Size (sqm) - Optional</label>
                    <input
                      type="number"
                      placeholder="450"
                      value={squareFootage}
                      onChange={(e) => setSquareFootage(e.target.value)}
                      className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                    />
                  </div>

                  <div className="pt-2">
                    <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-3">Features (Optional)</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {homeFeatures.map((feature) => (
                        <button
                          key={feature}
                          onClick={() => toggleFeature(feature)}
                          className={`px-3 py-2.5 rounded-md text-sm font-medium transition-colors border ${
                            features[feature]
                              ? 'bg-[#e38100] text-white border-[#e38100]'
                              : 'bg-white text-stone-700 border-stone-300 hover:border-stone-400'
                          }`}
                        >
                          {feature}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 5: Media */}
            {step === STEPS.IMAGES && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Add media</h2>
                <p className="text-[15px] text-stone-500 mb-8">{VIDEO_UPLOADS_AVAILABLE ? 'Photos and an optional walkthrough video to showcase your property.' : 'Photos to showcase your property.'}</p>

                {stagingSamplePhotos && (
                  <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-amber-900">Staging demonstration: photo uploads are switched off here.</p>
                    <button
                      type="button"
                      onClick={() => setImages(['hero-exterior-hd.jpg', 'interior-living.jpg', 'daytime-exterior.jpg'].map((f) => `${window.location.origin}/prototype-homepage/${f}`))}
                      className="text-sm font-semibold text-amber-900 underline whitespace-nowrap"
                    >
                      Use sample photos
                    </button>
                  </div>
                )}

                {/* Unified drop zone */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setMediaDragging(true); }}
                  onDragLeave={() => setMediaDragging(false)}
                  onDrop={handleMediaDrop}
                  onClick={() => document.getElementById('media-upload').click()}
                  className={`relative rounded-md p-10 text-center cursor-pointer transition-colors ${mediaDragging ? 'bg-stone-100/70 border border-dashed border-[#e38100]' : 'bg-white border border-dashed border-stone-300 hover:bg-stone-100/50 hover:border-stone-400'}`}
                >
                  <div className="flex flex-col items-center gap-3">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${mediaDragging ? 'bg-white' : 'bg-stone-100'}`}>
                      <ImageIcon className={`w-7 h-7 ${mediaDragging ? 'text-[#e38100]' : 'text-stone-400'}`} />
                    </div>
                    <div>
                      <p className="text-base font-semibold text-stone-900">
                        {mediaDragging ? 'Drop files here' : 'Click or drag files to upload'}
                      </p>
                      <p className="text-sm text-stone-400 mt-1">{VIDEO_UPLOADS_AVAILABLE ? 'Images (JPG, PNG, HEIC) and video (MP4, MOV, WebM)' : 'Images (JPG, PNG, HEIC)'}</p>
                    </div>
                  </div>
                  <input
                    type="file"
                    id="media-upload"
                    accept={VIDEO_UPLOADS_AVAILABLE ? 'image/*,.heic,.heif,video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v' : 'image/*,.heic,.heif'}
                    multiple
                    onChange={handleMediaUpload}
                    className="hidden"
                  />
                </div>

                {mediaError && (
                  <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-md flex items-center justify-between">
                    <p className="text-sm text-red-600">{mediaError}</p>
                    <button onClick={() => setMediaError(null)}>
                      <X className="w-4 h-4 text-red-400" />
                    </button>
                  </div>
                )}

                {/* Media grid — video first, then images */}
                {(video || images.length > 0) && (
                  <div className="mt-6">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <p className="text-sm font-medium text-stone-500">
                          {images.length} photo{images.length !== 1 ? 's' : ''}{video ? ' + 1 video' : ''}
                        </p>
                        {images.length > 1 && (
                          <p className="text-xs text-stone-400 mt-0.5">Drag to reorder. First image is the cover photo.</p>
                        )}
                      </div>
                      <button
                        onClick={() => document.getElementById('media-upload').click()}
                        className="text-sm font-semibold text-[#e38100] hover:text-[#cc7400] transition-colors"
                      >
                        + Add more
                      </button>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                      {/* Video thumbnail first */}
                      {video && (
                        <div className="relative group col-span-2 row-span-2">
                          <video
                            src={videoPreviewUrl}
                            className="w-full h-full min-h-[14rem] object-cover rounded-md border border-stone-200"
                            muted
                            playsInline
                            onMouseOver={(e) => e.target.play()}
                            onMouseOut={(e) => { e.target.pause(); e.target.currentTime = 0; }}
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 rounded-md transition-colors" />
                          <span className="absolute bottom-2 left-2 px-2 py-1 bg-black/70 text-white text-xs font-medium rounded-md flex items-center gap-1">
                            <Video className="w-3 h-3" /> Video
                          </span>
                          <button
                            onClick={(e) => { e.stopPropagation(); removeVideo(); }}
                            className="absolute top-2 right-2 w-7 h-7 bg-black/60 hover:bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      {/* Image thumbnails */}
                      {images.map((img, i) => {
                        const src = typeof img === 'string' ? img : img?.preview;
                        if (!src) return null;
                        const isExternal = typeof img === 'string' && img.startsWith('http');
                        return (
                          <div
                            key={i}
                            className={`relative group aspect-square ${dragIndex === i ? 'opacity-40' : ''} ${dragOverIndex === i && dragIndex !== i ? 'ring-2 ring-[#e38100] rounded-md' : ''}`}
                            draggable
                            onDragStart={() => setDragIndex(i)}
                            onDragOver={(e) => { e.preventDefault(); setDragOverIndex(i); }}
                            onDragEnd={() => {
                              if (dragIndex !== null && dragOverIndex !== null) reorderImages(dragIndex, dragOverIndex);
                              setDragIndex(null);
                              setDragOverIndex(null);
                            }}
                          >
                            <img
                              src={src}
                              style={i === 0 && heroFocalPoint ? { objectPosition: heroFocalPoint } : undefined}
                              className="w-full h-full object-cover rounded-md border border-stone-200"
                              alt={`upload-${i}`}
                              draggable={false}
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 rounded-md transition-colors" />
                            <div className="absolute top-2 left-2 flex items-center gap-1">
                              <span className="w-7 h-7 bg-black/60 text-white rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing">
                                <GripVertical className="w-3.5 h-3.5" />
                              </span>
                              {i === 0 && (
                                <span className="px-1.5 py-0.5 bg-[#e38100] text-white text-[10px] font-medium uppercase tracking-wider rounded-sm">Cover</span>
                              )}
                            </div>
                            {i === 0 && (
                              <button
                                onClick={(e) => { e.stopPropagation(); setShowHeroPositioner(true); }}
                                className="absolute bottom-2 left-2 px-2 py-1 bg-black/60 hover:bg-black/75 text-white text-[10px] font-semibold rounded-md sm:opacity-0 sm:group-hover:opacity-100 transition-all"
                              >
                                {heroFocalPoint ? 'Reposition' : 'Position'}
                              </button>
                            )}
                            <button
                              onClick={() => removeImage(i)}
                              className="absolute top-2 right-2 w-7 h-7 bg-black/60 hover:bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 6: Title & Description */}
            {step === STEPS.TITLE && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Listing details</h2>
                <p className="text-[15px] text-stone-500 mb-8">Add a title and a short description for the listing.</p>

                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Title</label>
                    <input
                      type="text"
                      placeholder="Beautiful family home in..."
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 text-base"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.14em] text-stone-500 mb-2">Description (Optional)</label>
                    <textarea
                      placeholder="Describe the property..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={5}
                      className="w-full px-4 py-3 rounded-md border border-stone-300 bg-white focus:border-[#e38100] focus:ring-1 focus:ring-[#e38100]/30 outline-none transition-colors text-stone-900 resize-none"
                    />
                  </div>

                  {/* Agent Selector (listing-agent profiles belong to the signed-in user, so not used when creating for another agent) */}
                  {!ownerUid && <AgentSelector
                    agents={teamAgents}
                    selectedAgentId={selectedAgentId}
                    onSelect={setSelectedAgentId}
                    onAddNew={() => setShowAgentModal(true)}
                  />}
                </div>
              </div>
            )}

            {/* Agent Modal for inline create */}
            <AnimatePresence>
              {showAgentModal && (
                <AgentModal
                  show={showAgentModal}
                  onClose={() => setShowAgentModal(false)}
                  onSave={(saved) => {
                    setTeamAgents((prev) => [...prev, saved]);
                    setSelectedAgentId(saved.id);
                  }}
                  userId={user.uid}
                />
              )}
            </AnimatePresence>

            {/* Step 7: Terms & Conditions */}
            {step === STEPS.TERMS && (
              <div className="">
                <h2 className="font-serif text-[28px] sm:text-3xl leading-tight text-stone-900 mb-2">Terms &amp; Conditions</h2>
                <p className="text-[15px] text-stone-500 mb-8">Please read and accept the terms before submitting your property.</p>

                {termsLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="w-6 h-6 animate-spin text-[#e38100]" />
                  </div>
                ) : termsText ? (
                  <div className="bg-stone-50 border border-stone-200 rounded-md p-5 max-h-[400px] overflow-y-auto mb-6">
                    <p className="text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">{termsText}</p>
                  </div>
                ) : (
                  <div className="bg-stone-50 border border-stone-200 rounded-md p-5 mb-6">
                    <p className="text-sm text-stone-500 italic">Terms and conditions are being updated. By proceeding, you agree to the Premarket platform terms of use.</p>
                  </div>
                )}

                {ownerUid && (
                  <p data-testid="managed-terms-note" className="mb-4 rounded-md border border-stone-200 bg-white p-4 text-sm text-stone-600">
                    You are accepting these terms yourself, as the person creating this campaign for{' '}
                    <strong>{assignable.agents.find((a) => a.uid === ownerUid)?.name || 'the selected agent'}</strong>.
                    The agent has not personally accepted them. Your acceptance is recorded against your name.
                  </p>
                )}

                <label
                  className={`flex items-center gap-3 p-4 rounded-md border cursor-pointer transition-all ${
                    termsAccepted
                      ? 'border-[#e38100] bg-white'
                      : 'border-stone-300 hover:border-stone-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="w-5 h-5 rounded border-stone-300 text-[#e38100] focus:ring-[#e38100]/20 accent-[#e38100]"
                  />
                  <span className="text-sm font-medium text-stone-900">
                    I have read and agree to the terms and conditions
                  </span>
                </label>

                {!termsAccepted && errors.step && (
                  <p className="mt-3 text-sm text-[#e38100] font-medium">You must accept the terms to continue.</p>
                )}

                {!eventMode && (<>
                {!testCampaign && promoAvailable && (
                  <div data-testid="promo-code" className="mt-5">
                    <label htmlFor="promo-code-input" className="block text-sm font-medium text-stone-900 mb-2">
                      Promo Code <span className="font-normal text-stone-500">(optional)</span>
                    </label>
                    {promoApplied ? (
                      <div role="status" className="flex items-start justify-between gap-3 rounded-md border border-emerald-300 bg-emerald-50 p-4">
                        <div className="text-sm text-emerald-900">
                          <p className="font-medium">{promo.message}</p>
                          {promo.agentName && (
                            <p className="mt-1 text-emerald-800">Free campaign for <strong>{promo.agentName}</strong>, the selling agent.</p>
                          )}
                        </div>
                        <button type="button" onClick={() => { clearPromo(); setPromoInput(''); }} className="text-sm font-medium text-emerald-900 underline whitespace-nowrap">
                          Remove
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <input
                            id="promo-code-input"
                            type="text"
                            value={promoInput}
                            onChange={(e) => { setPromoInput(e.target.value); if (promo.status === 'error') setPromo(PROMO_IDLE); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } }}
                            autoComplete="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            placeholder="Enter code"
                            className="flex-1 min-w-0 rounded-md border border-stone-300 bg-white px-3 py-2.5 text-sm uppercase tracking-wide text-stone-900 placeholder:normal-case placeholder:tracking-normal focus:border-[#e38100] focus:outline-none focus:ring-2 focus:ring-[#e38100]/20"
                          />
                          <button
                            type="button"
                            onClick={applyPromo}
                            disabled={!promoInput.trim() || promo.status === 'checking'}
                            className="px-5 py-2.5 rounded-md border border-stone-300 bg-white text-sm font-medium text-stone-800 hover:bg-stone-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {promo.status === 'checking' ? 'Checking…' : 'Apply'}
                          </button>
                        </div>
                        {promo.status === 'error' && <p role="alert" className="mt-2 text-sm text-red-700">{promo.message}</p>}
                      </>
                    )}
                  </div>
                )}
                </>)}

                {testCampaignOffered && (
                  <label
                    data-testid="test-campaign-option"
                    className={`mt-4 flex items-start gap-3 p-4 rounded-md border cursor-pointer transition-all ${
                      testCampaign ? 'border-amber-500 bg-amber-50' : 'border-dashed border-stone-300 hover:border-stone-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={testCampaign}
                      onChange={(e) => { setTestCampaign(e.target.checked); managedRequestId.current = null; if (e.target.checked) clearPromo(); }}
                      className="mt-0.5 w-5 h-5 rounded border-stone-300 accent-amber-600"
                    />
                    <span className="text-sm text-stone-900">
                      <span className="font-semibold">Test campaign</span>
                      <span className="block text-stone-600 mt-0.5">
                        Premarket testing only. No campaign fee is charged; everything else works exactly like a real
                        campaign, including emails to the selling agent. Labelled Test and left out of reporting.
                        Leave unticked for any real campaign.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Error */}
            {errors.step && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 bg-red-50 border border-red-200 rounded-md p-4 text-center"
              >
                <p className="text-red-700 text-sm font-medium">{errors.step}</p>
              </motion.div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Navigation */}
      <div className="bg-[#faf9f7]/95 backdrop-blur border-t border-stone-200 sticky bottom-0 z-10">
        <div className="max-w-2xl mx-auto px-5 sm:px-8 py-4">
          {/* Pricing disclosure — shown once, directly above Submit, on
              the terms/final step only. Figures come from the live
              /api/public/pricing-info endpoint (see pricingInfo
              state above), which reads the real settings/invoicing
              document server-side — never hardcoded independently of
              it, so this can't drift out of sync if pricing/terms
              are ever changed from the admin settings page. The
              30-day consolidation cycle itself isn't an admin-
              configurable setting (DEFAULT_BILLING_CYCLE_DAYS is a
              fixed constant in billingService.js), so that figure is
              safe to state directly. */}
          {step === STEPS.TERMS && eventMode && (
            <div data-testid="event-fee" className="mb-3 bg-sky-50 border border-sky-200 rounded-md px-4 py-3">
              <p className="text-sm font-medium text-sky-950">Sponsored Your Day campaign: A$200 value, you pay $0</p>
              <p className="text-xs text-sky-900 mt-1 leading-relaxed">
                No Premarket campaign fee applies to this campaign, and it is never added to an invoice. Proposed partnership concept: subject to Harcourts approval.
              </p>
            </div>
          )}
          {/* A sponsored Your Day campaign shows only the notice above: none of the fee panels below. */}
          {!eventMode && (<>
          {step === STEPS.TERMS && pricingLoadFailed && retail.state === 'none' && (
            <div className="mb-3 bg-red-50 border border-red-200 rounded-md px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-sm text-red-700">
                Unable to confirm current pricing. Submission is disabled until this is confirmed.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPricingLoadFailed(false);
                  fetch('/api/public/pricing-info')
                    .then((res) => { if (!res.ok) throw new Error(`pricing-info returned ${res.status}`); return res.json(); })
                    .then((data) => { setPricingInfo((prev) => ({ ...prev, ...data })); setPricingLoaded(true); })
                    .catch(() => setPricingLoadFailed(true));
                }}
                className="text-sm font-semibold text-red-700 underline whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          )}
          {step === STEPS.TERMS && retailFailed && (
            <div className="mb-3 bg-red-50 border border-red-200 rounded-md px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-sm text-red-700">
                Unable to confirm current pricing. Submission is disabled until this is confirmed.
              </p>
              <button
                type="button"
                onClick={loadRetailPricing}
                className="text-sm font-semibold text-red-700 underline whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          )}
          {step === STEPS.TERMS && promoApplied && (
            <div data-testid="promo-fee" className="mb-3 bg-emerald-50 border border-emerald-200 rounded-md px-4 py-3">
              <p className="text-sm font-medium text-emerald-900">Premarket campaign fee — FREE ({promo.code})</p>
              <p className="text-xs text-emerald-800 mt-1 leading-relaxed">No Premarket campaign fee applies to this campaign.</p>
            </div>
          )}
          {step === STEPS.TERMS && !promoApplied && !retailFailed && retail.state === 'retail' && (
            <div className="mb-3 bg-stone-100/60 border border-stone-200 rounded-md px-4 py-3">
              {/* Who pays is the office's stated payer (campaignPricingService): display only; Premarket always bills the agency. */}
              {retail.payer === 'agent_or_vendor' ? (
                <>
                  <p className="text-sm font-medium text-stone-900">
                    Premarket campaign fee — ${retail.price} AUD total per campaign
                  </p>
                  <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                    The campaign fee can be paid by either the agent or the vendor, through your agency.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-stone-900">
                    Premarket campaign fee — ${retail.price} AUD per campaign
                  </p>
                  <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                    The campaign fee is payable by the vendor through your agency.
                  </p>
                </>
              )}
            </div>
          )}
          {step === STEPS.TERMS && !retailFailed && retail.state === 'unknown' && (
            <div className="mb-3 bg-stone-100/60 border border-stone-200 rounded-md px-4 py-3">
              <p className="text-sm font-medium text-stone-900">Confirming current pricing…</p>
            </div>
          )}
          {step === STEPS.TERMS && !promoApplied && !pricingLoadFailed && retail.state === 'none' && (
            <div className="mb-3 bg-stone-100/60 border border-stone-200 rounded-md px-4 py-3">
              <p className="text-sm font-medium text-stone-900">
                {pricingLoaded
                  ? `Premarket campaign fee — $${pricingInfo.pricePerListing} AUD (${pricingInfo.gstRate === 0 ? 'no GST charged' : 'plus GST'})`
                  : 'Confirming current pricing…'}
              </p>
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                By submitting this property, you acknowledge that your agency will be charged ${pricingInfo.pricePerListing}. Charges are consolidated into one agency invoice every 30 days, with payment due within {pricingInfo.paymentTermsDays} days of issue.
              </p>
            </div>
          )}
          </>)}
          <div className="flex justify-between items-center">
            {step > STEPS.ADDRESS ? (
              <button
                onClick={onBack}
                className="px-5 py-3 rounded-md border border-stone-300 text-stone-700 text-sm font-medium tracking-wide hover:bg-stone-100/70 transition-colors"
              >
                Back
              </button>
            ) : (
              <div />
            )}

            {step < STEPS.TERMS ? (
              <button
                onClick={onNext}
                className="px-8 py-3 bg-[#e38100] hover:bg-[#cc7400] text-white text-sm font-medium tracking-wide rounded-md transition-colors"
              >
                Continue
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={isSubmitting || !termsAccepted || !pricingReady && !eventMode}
                className="px-8 py-3 bg-[#e38100] hover:bg-[#cc7400] text-white text-sm font-medium tracking-wide rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Submitting...' : eventMode ? 'Create sponsored campaign' : !pricingReady ? 'Confirming pricing…' : 'Submit Property'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Saving Overlay */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-md p-10 shadow-xl text-center max-w-md mx-4">
            <div className="w-14 h-14 border-4 border-[#e38100] border-t-transparent rounded-full animate-spin mx-auto mb-5"></div>
            <h2 className="font-serif text-xl text-stone-900 mb-2">Creating listing...</h2>
            <p className="text-stone-500 text-sm">This will only take a moment.</p>
          </div>
        </div>
      )}

      {showHeroPositioner && images[0] && (
        <ImagePositioner
          imageSrc={typeof images[0] === 'string' ? images[0] : images[0]?.preview}
          aspect={16 / 10}
          cropShape="rect"
          minZoom={1}
          maxZoom={1}
          title="Position your cover photo"
          description="Drag to choose what's centred when this photo is shown as the listing's hero image."
          onCancel={() => setShowHeroPositioner(false)}
          onSave={handleHeroPositionerSave}
          saving={positioningHero}
        />
      )}
    </div>
  );
}
