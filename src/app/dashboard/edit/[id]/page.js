'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAgent } from '../../../hooks/useRequireAgent';
import { authFetch } from '../../../utils/authFetch';
import { db } from '../../../firebase/clientApp';
import { useJsApiLoader } from '@react-google-maps/api';
import {
  doc,
  getDoc,
  getDocs,
  updateDoc,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
} from 'firebase/firestore';
import AgentSelector from '../../../components/AgentSelector';
import AddressField, { addressFromProperty } from '../../../components/AddressField';
import { countryOf, currencyForCountry, labelCurrency } from '../../../utils/campaignCountry';
import AgentModal from '../../../components/AgentModal';
import ImagePositioner from '../../../components/ImagePositioner';
import { cropAreaToObjectPosition } from '../../../utils/imageCrop';
import { enqueuePropertyUpload, enqueueManagedMediaUpload, enqueueManagedVideoUpload, VIDEO_UPLOADS_AVAILABLE, VIDEO_UNAVAILABLE_MESSAGE } from '../../../utils/mediaUploadManager';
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
  GripVertical,
} from 'lucide-react';
import { loginUrlForCurrentPage } from '../../../utils/loginRedirect';
import { readDashboardRoleHint } from '../../components/BsoCampaigns';
import { EditSkeleton } from '../../components/PageSkeletons';

const STEPS = {
  ADDRESS: 1,
  TYPE: 2,
  PRICE: 3,
  DETAILS: 4,
  IMAGES: 5,
  TITLE: 6,
};
// The seller-eagerness step was removed (as in Add Property). Saving never writes isEager, so any answer
// already on a property is kept as it is.

const homeTypes = ['House', 'Apartment', 'Villa', 'Townhouse', 'Acreage', 'Duplex', 'Land'];
const homeFeatures = [
  'Pool', 'Granny Flat', 'Solar', 'Air Conditioning',
  'Outdoor Entertainment Area', 'Garage / Secure Parking',
  'Study', 'Ensuite', 'Smart Home Features', 'Built-in Wardrobes',
];

const GMAPS_LIBRARIES = ['places'];

export default function EditPropertyPage() {
  useRequireAgent();
  const { user, userData, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const propertyId = params.id;

  const { isLoaded: mapsLoaded } = useJsApiLoader({
    id: 'gmaps-script',
    googleMapsApiKey: 'AIzaSyBbLrFWUU62O_by81ihAVKvye4bHA0sah8',
    libraries: GMAPS_LIBRARIES,
  });

  const [step, setStep] = useState(STEPS.ADDRESS);
  const [pageLoading, setPageLoading] = useState(true);

  // Property fields
  const [formattedAddress, setFormattedAddress] = useState('');
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState(null);
  // The address step (components/AddressField.js). A changed address is saved through /api/properties/{id}/address
  // (validated, audited, coordinates kept unless the building changes); other edits never touch the address.
  const [addressInfo, setAddressInfo] = useState({ valid: false });
  const [originalAddress, setOriginalAddress] = useState(null);
  // The campaign's stored country ('AU' when absent). Chosen when the campaign was created; not changed here.
  const [country, setCountry] = useState('AU');
  const savedAddress = useRef('');
  const handleAddressChange = (info) => {
    setAddressInfo(info);
    setFormattedAddress(info.valid ? info.formattedAddress || '' : '');
    setAddress(info.valid ? info.address || '' : '');
    setLocation(info.location || null);
  };
  const [type, setType] = useState(null);
  const [listingStatus, setListingStatus] = useState('premarket');
  const [priceRaw, setPriceRaw] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [carSpaces, setCarSpaces] = useState('');
  const [squareFootage, setSquareFootage] = useState('');
  const [features, setFeatures] = useState({});
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  // Images: mix of existing URL strings and new File objects
  const [images, setImages] = useState([]);
  // CSS object-position string ("x% y%") for the cover photo — see
  // dashboard/add/page.js's own ImagePositioner wiring for the full
  // rationale; cleared whenever the cover photo itself changes, since a
  // focal point chosen on one photo has no meaning on a different one.
  const [heroFocalPoint, setHeroFocalPoint] = useState(null);
  const [showHeroPositioner, setShowHeroPositioner] = useState(false);
  const [positioningHero, setPositioningHero] = useState(false);
  const [video, setVideo] = useState(null); // new File to upload
  const [existingVideoUrl, setExistingVideoUrl] = useState(null);
  const [savedVideoUrl, setSavedVideoUrl] = useState(null); // the campaign's videoUrl when the page loaded (managing BSO removal)
  const [showSuburbOnly, setShowSuburbOnly] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');


  // Agent assignment state
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const [teamAgents, setTeamAgents] = useState([]);
  const [showAgentModal, setShowAgentModal] = useState(false);

  // 'owner' edits write the property directly (unchanged). 'manager' = the campaign's managing BSO or an office admin, who
  // cannot write the property directly (firestore.rules keep client writes owner-only): their changes go through the server.
  const [manageRole, setManageRole] = useState(null);
  const managerMode = manageRole === 'bso' || manageRole === 'officeAdmin' || manageRole === 'teamManager';
  // A team manager runs their team's campaigns the way a managing BSO does (video too; back to their Dashboard).
  const bsoLikeManager = manageRole === 'bso' || manageRole === 'teamManager';

  // UX state
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  // Redirect if not logged in
  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(loginUrlForCurrentPage());
    }
  }, [user, authLoading, router]);

  // Load property data
  useEffect(() => {
    if (!user || !propertyId) return;

    const loadProperty = async () => {
      setPageLoading(true);
      // The server's role check for a campaign the user manages but doesn't own. For users the app already knows manage
      // campaigns (office admin, or a BSO on this device), it starts alongside the property read instead of after it.
      // The server decides whether this user may manage the campaign (managing BSO / office admin / team manager) and, if
      // so, returns the form's fields: the property document is readable only by its owner (firestore.rules).
      const checkRole = async () => {
        try {
          const res = await authFetch(`/api/properties/${propertyId}/managed`);
          if (res.ok) { const r = await res.json(); return r.canEdit && r.role ? { role: r.role, property: r.property || null } : null; }
        } catch { /* not allowed */ }
        return null;
      };
      const likelyManager = userData?.isOfficeAdmin === true || ['bso', 'team'].includes(readDashboardRoleHint(user.uid));
      const earlyRole = likelyManager ? checkRole() : null;
      try {
        // The owner (and a superAdmin) reads the document directly; anyone else is refused by the rules, exactly like a
        // campaign that does not exist, and falls through to the server check below.
        let p = null;
        try {
          const snap = await getDoc(doc(db, 'properties', propertyId));
          p = snap.exists() ? snap.data() : null;
        } catch (err) {
          if (err?.code !== 'permission-denied') throw err;
        }

        // Verify ownership, or that the server lets this user manage the campaign (managing BSO / office admin).
        if (!p || p.userId !== user.uid) {
          const managed = await (earlyRole || checkRole());
          const role = managed?.role;
          if ((role !== 'bso' && role !== 'officeAdmin' && role !== 'teamManager') || !managed.property) {
            router.push('/dashboard');
            return;
          }
          setManageRole(role);
          p = managed.property;
        }

        setFormattedAddress(p.formattedAddress || '');
        setAddress(p.address || '');
        setLocation(p.location || null);
        setCountry(countryOf(p));
        setAddressInfo(addressFromProperty(p));
        setOriginalAddress(addressFromProperty(p));
        savedAddress.current = p.formattedAddress || '';
        // Normalize propertyType: could be a number (1-5), a string number ("1"-"5"), or a string name ("House", "Apartment", etc.)
        const rawType = p.propertyType;
        if (rawType != null) {
          const num = Number(rawType);
          if (!isNaN(num) && num >= 1 && num <= homeTypes.length) {
            setType(num);
          } else if (typeof rawType === 'string') {
            const idx = homeTypes.findIndex(t => t.toLowerCase() === rawType.toLowerCase());
            setType(idx !== -1 ? idx + 1 : null);
          } else {
            setType(null);
          }
        } else {
          setType(null);
        }
        setListingStatus(p.listingStatus || 'premarket');
        setPriceRaw(String(p.price || '').replace(/[^0-9]/g, ''));
        setBedrooms(p.bedrooms != null ? String(p.bedrooms) : '');
        setBathrooms(p.bathrooms != null ? String(p.bathrooms) : '');
        setCarSpaces(p.carSpaces != null ? String(p.carSpaces) : '');
        setSquareFootage(p.squareFootage != null ? String(p.squareFootage) : '');
        setTitle(p.title || '');
        setDescription(p.description || '');

        // Features as object
        const featObj = {};
        (p.features || []).forEach(f => { featObj[f] = true; });
        setFeatures(featObj);

        // Existing images as URL strings
        setImages(p.imageUrls || []);
        setHeroFocalPoint(p.heroFocalPoint || null);

        // Existing video
        setExistingVideoUrl(p.videoUrl || p.aiVideo?.url || null);
        setSavedVideoUrl(p.videoUrl || null);

        // Eagerness

        // Client info
        setClientName(p.clientName || '');
        setClientEmail(p.clientEmail || '');
        setClientPhone(p.clientPhone || '');

        // Address visibility
        setShowSuburbOnly(p.showSuburbOnly || false);

        // Agent assignment
        setSelectedAgentId(p.agentId || null);
      } catch (err) {
        console.error('Error loading property:', err);
        router.push('/dashboard');
      } finally {
        setPageLoading(false);
      }
    };
    loadProperty();
  }, [user, propertyId, router]);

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

  // Saves a changed address (no-op when unchanged). Same campaign, link, opinions, photos and charge.
  const saveAddressIfChanged = async () => {
    if (!addressInfo.valid || addressInfo.formattedAddress === savedAddress.current) return;
    const res = await authFetch(`/api/properties/${propertyId}/address`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        formattedAddress: addressInfo.formattedAddress,
        unitNumber: addressInfo.unitNumber || '', streetNumber: addressInfo.streetNumber, streetName: addressInfo.streetName,
        suburb: addressInfo.suburb, state: addressInfo.state, postcode: addressInfo.postcode,
        ...(country === 'NZ' ? { city: addressInfo.city || '' } : {}), // the server checks it against the campaign's own country
        addressSource: addressInfo.addressSource, googlePlaceId: addressInfo.googlePlaceId || null,
        location: addressInfo.location || null, locationSource: addressInfo.locationSource,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(out.error || 'The address could not be saved.'), { addressError: true });
    savedAddress.current = addressInfo.formattedAddress;
  };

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
        // The managing BSO handles video too (uploaded like an agent's own, attached through the server). Office admins: photos only.
        if (managerMode && !bsoLikeManager) {
          setMediaError('Photos only here: the selling agent can add a video to their own campaign.');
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
    if (videoFile) {
      setVideo(videoFile);
      setExistingVideoUrl(null);
    }
  };

  const handleMediaDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setMediaDragging(false);
    processMediaFiles(Array.from(e.dataTransfer.files));
  };

  const removeImage = (index) => {
    if (index === 0) setHeroFocalPoint(null);
    setImages((prev) => {
      const newImages = [...prev];
      const removed = newImages.splice(index, 1)[0];
      if (typeof removed !== 'string' && removed?.preview) URL.revokeObjectURL(removed.preview);
      return newImages;
    });
  };

  const removeVideo = () => {
    setVideo(null);
    setExistingVideoUrl(null);
  };

  const reorderImages = (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return;
    if (fromIndex === 0 || toIndex === 0) setHeroFocalPoint(null);
    setImages(prev => {
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  };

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
      if (addressInfo.needsConfirmation) {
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

  // Submit — update existing property
  const handleSubmit = async () => {
    setErrors({});
    if (!validateStep()) return;
    if (!user) return;

    if (managerMode) return submitAsManager();

    try {
      setIsSubmitting(true);

      const existingUrls = images.filter(img => typeof img === 'string');
      const newFiles = images.filter(img => typeof img !== 'string');
      const hasNewMedia = newFiles.length > 0 || (video && !existingVideoUrl);

      // A changed address first (validated + audited on the server); nothing else is saved if it is refused.
      await saveAddressIfChanged();

      // Save metadata immediately (with existing images, new ones added in background). The address and its
      // coordinates are not part of this save, so an unrelated edit can never change or clear them.
      const updateData = {
        bathrooms,
        bedrooms,
        carSpaces,
        description,
        imageUrls: existingUrls,
        heroFocalPoint: heroFocalPoint || null,
        features: Object.keys(features).filter((f) => features[f]),
        price: priceRaw,
        squareFootage,
        title,
        propertyType: type,
        listingStatus,
        showSuburbOnly,
        clientName: clientName.trim() || null,
        clientEmail: clientEmail.trim() || null,
        clientPhone: clientPhone.trim() || null,
        agentId: selectedAgentId || null,
        agentName: selectedAgentId ? (teamAgents.find(a => a.id === selectedAgentId)?.name || null) : null,
        agentAvatar: selectedAgentId ? (teamAgents.find(a => a.id === selectedAgentId)?.avatar || null) : null,
        updatedAt: serverTimestamp(),
        ...(existingVideoUrl ? { videoUrl: existingVideoUrl } : !video ? { videoUrl: null } : { videoUrl: existingVideoUrl || null }),
        ...(newFiles.length > 0 && {
          imageUploadProgress: { uploaded: 0, total: newFiles.length, inProgress: true },
        }),
      };

      await updateDoc(doc(db, 'properties', propertyId), updateData);
      await setDoc(doc(db, 'draftProperties', propertyId), { ...updateData, override: true }, { merge: true });

      // Kick off background upload if there are new files
      if (hasNewMedia) {
        const filesCopy = [...newFiles];
        const videoCopy = video;
        enqueuePropertyUpload({ propertyId, userId: user.uid, label: `Media for ${formattedAddress || address || 'campaign'}`, files: filesCopy, video: videoCopy });
      }

      // Redirect immediately
      router.push(`/dashboard?updated=1`);
    } catch (err) {
      console.error('Update failed:', err);
      setErrors({ step: err?.addressError ? err.message : 'Something went wrong. Please try again.' });
      setIsSubmitting(false);
    }
  };

  // Managing BSO / office admin: details through the server (allowlisted), new photos through the background upload
  // manager (uploaded via the server, attached via the server). A managing BSO can also add, replace or remove the video
  // (uploaded like an agent's own video, attached via the server). Ownership, the listing agent and billing are untouched.
  const submitAsManager = async () => {
    const existingUrls = images.filter((img) => typeof img === 'string');
    const newFiles = images.filter((img) => typeof img !== 'string');
    try {
      setIsSubmitting(true);
      await saveAddressIfChanged(); // a changed address first; nothing else is saved if it is refused
      const res = await authFetch(`/api/properties/${propertyId}/managed/details`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property: {
            bathrooms, bedrooms, carSpaces, description,
            imageUrls: existingUrls, heroFocalPoint: heroFocalPoint || null,
            features: Object.keys(features).filter((f) => features[f]),
            price: priceRaw, squareFootage, title, propertyType: type, listingStatus, showSuburbOnly,
          },
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'The changes could not be saved.');
      if (newFiles.length > 0) {
        enqueueManagedMediaUpload({ propertyId, userId: user.uid, label: `Photos for ${formattedAddress || address || 'campaign'}`, files: [...newFiles] });
      }
      if (bsoLikeManager) {
        if (video) {
          enqueueManagedVideoUpload({ propertyId, userId: user.uid, label: `Video for ${formattedAddress || address || 'campaign'}`, video });
        } else if (savedVideoUrl && !existingVideoUrl) {
          const vr = await authFetch(`/api/properties/${propertyId}/managed/video`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoUrl: null }) });
          if (!vr.ok) throw new Error((await vr.json().catch(() => ({}))).error || 'The video could not be removed.');
        }
      }
      router.push(bsoLikeManager ? '/dashboard?updated=1' : '/dashboard/office/campaigns?updated=1');
    } catch (err) {
      console.error('Managed update failed:', err);
      setErrors({ step: err.message || 'Something went wrong. Please try again.' });
      setIsSubmitting(false);
    }
  };

  if (authLoading || pageLoading) return <EditSkeleton />;

  if (!user) return null;

  const totalSteps = Object.keys(STEPS).length;
  const progressPercent = (Math.min(step, totalSteps) / totalSteps) * 100;

  const hasVideo = video || existingVideoUrl;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => step === STEPS.ADDRESS ? router.push(`/dashboard/property/${propertyId}`) : onBack()}
                className="p-2 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <ArrowLeft className="w-5 h-5 text-slate-600" />
              </button>
              <div>
                <h1 className="text-lg font-bold text-slate-900">Edit Property</h1>
                <p className="text-xs text-slate-500">Step {step} of {totalSteps}</p>
              </div>
            </div>
            <button
              onClick={() => router.push(`/dashboard/property/${propertyId}`)}
              className="p-2 hover:bg-slate-100 rounded-xl transition-colors"
            >
              <X className="w-5 h-5 text-slate-600" />
            </button>
          </div>

          {/* Progress Bar */}
          <div className="mt-3 w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-r from-[#e48900] to-[#c64500]"
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
          >
            {/* Step 1: Address */}
            {step === STEPS.ADDRESS && (
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Where is the property?</h2>
                <p className="text-slate-500 mb-6">Correct the address here: add a unit number, choose a suggestion, or enter it manually. The campaign link, opinions and photos stay the same.</p>

                <AddressField mapsLoaded={mapsLoaded} value={addressInfo} onChange={handleAddressChange} idPrefix="edit-address" original={originalAddress} country={country} key={country} />

                {/* Show Address Toggle */}
                {address && (
                  <div className="mt-6 flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <div>
                      <p className="text-sm font-medium text-slate-700">Hide street address</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {showSuburbOnly
                          ? `Buyers will only see "${address}" — map will be hidden`
                          : 'Full address and map will be visible to buyers'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSuburbOnly(!showSuburbOnly)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showSuburbOnly ? 'bg-orange-500' : 'bg-slate-300'}`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${showSuburbOnly ? 'translate-x-6' : 'translate-x-1'}`}
                      />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Type */}
            {step === STEPS.TYPE && (
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Property type</h2>
                <p className="text-slate-500 mb-6">Choose the one that fits best.</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {homeTypes.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => setType(idx + 1)}
                      className={`px-6 py-4 rounded-xl text-lg font-medium transition-all border ${
                        type === idx + 1
                          ? 'bg-gradient-to-r from-[#e48900] to-[#c64500] text-white border-orange-500 shadow-lg'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300 hover:shadow-md'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>

                {/* Listing Status Toggle */}
                <div className="mt-8 pt-6 border-t border-slate-200">
                  <label className="block text-sm font-medium text-slate-700 mb-3">Listing status</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => setListingStatus('premarket')}
                      className={`px-5 py-3.5 rounded-xl text-sm font-semibold transition-all border ${
                        listingStatus === 'premarket'
                          ? 'bg-gradient-to-r from-[#e48900] to-[#c64500] text-white border-orange-500 shadow-lg'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
                      }`}
                    >
                      Pre-Market
                    </button>
                    <button
                      onClick={() => setListingStatus('on-market')}
                      className={`px-5 py-3.5 rounded-xl text-sm font-semibold transition-all border ${
                        listingStatus === 'on-market'
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-lg'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      On Market
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 mt-2">
                    {listingStatus === 'premarket'
                      ? 'This property is not yet publicly listed \u2014 collect buyer opinions to validate pricing.'
                      : 'This property is currently listed on the market \u2014 collect buyer opinions alongside your campaign.'}
                  </p>
                </div>
              </div>
            )}

            {/* Step 3: Price */}
            {step === STEPS.PRICE && (
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Expected price</h2>
                <p className="text-slate-500 mb-6">Give us a ballpark figure.</p>

                <div className="relative">
                  <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 w-6 h-6 text-slate-400" />
                  <input
                    type="text"
                    placeholder="750,000"
                    value={formattedPrice}
                    onChange={(e) => {
                      const numeric = (e.target.value || '').replace(/\D/g, '');
                      setPriceRaw(numeric);
                    }}
                    className="w-full pl-12 pr-4 py-4 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-2xl font-semibold"
                  />
                </div>
              </div>
            )}

            {/* Step 4: Details */}
            {step === STEPS.DETAILS && (
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Property details</h2>
                <p className="text-slate-500 mb-6">The basic details.</p>

                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">Bedrooms</label>
                      <input
                        type="number"
                        placeholder="3"
                        value={bedrooms}
                        onChange={(e) => setBedrooms(e.target.value)}
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">Bathrooms</label>
                      <input
                        type="number"
                        placeholder="2"
                        value={bathrooms}
                        onChange={(e) => setBathrooms(e.target.value)}
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">Car Spaces</label>
                      <input
                        type="number"
                        placeholder="2"
                        value={carSpaces}
                        onChange={(e) => setCarSpaces(e.target.value)}
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">Land Size (sqm) - Optional</label>
                    <input
                      type="number"
                      placeholder="450"
                      value={squareFootage}
                      onChange={(e) => setSquareFootage(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-lg"
                    />
                  </div>

                  <div className="pt-2">
                    <label className="block text-sm font-medium text-slate-700 mb-3">Features (Optional)</label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {homeFeatures.map((feature) => (
                        <button
                          key={feature}
                          onClick={() => toggleFeature(feature)}
                          className={`px-3 py-2.5 rounded-xl text-sm font-medium transition-all border ${
                            features[feature]
                              ? 'bg-gradient-to-r from-[#e48900] to-[#c64500] text-white border-orange-500'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'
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
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-1">Add media</h2>
                <p className="text-slate-500 mb-6">{VIDEO_UPLOADS_AVAILABLE ? 'Photos and an optional walkthrough video to showcase your property.' : 'Photos to showcase your property.'}</p>

                {/* Unified drop zone */}
                <div
                  onDragOver={(e) => { e.preventDefault(); setMediaDragging(true); }}
                  onDragLeave={() => setMediaDragging(false)}
                  onDrop={handleMediaDrop}
                  onClick={() => document.getElementById('media-upload').click()}
                  className={`relative rounded-2xl p-10 text-center cursor-pointer transition-all duration-200 ${mediaDragging ? 'bg-orange-50 border-2 border-orange-400 scale-[1.01]' : 'bg-slate-50 border-2 border-dashed border-slate-200 hover:bg-orange-50/50 hover:border-orange-300'}`}
                >
                  <div className="flex flex-col items-center gap-3">
                    <div className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors ${mediaDragging ? 'bg-orange-100' : 'bg-slate-100'}`}>
                      <ImageIcon className={`w-7 h-7 ${mediaDragging ? 'text-orange-500' : 'text-slate-400'}`} />
                    </div>
                    <div>
                      <p className="text-base font-semibold text-slate-900">
                        {mediaDragging ? 'Drop files here' : 'Click or drag files to upload'}
                      </p>
                      <p className="text-sm text-slate-400 mt-1">{VIDEO_UPLOADS_AVAILABLE ? 'Images (JPG, PNG, HEIC) and video (MP4, MOV, WebM)' : 'Images (JPG, PNG, HEIC)'}</p>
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
                  <div className="mt-2 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between">
                    <p className="text-sm text-red-600">{mediaError}</p>
                    <button onClick={() => setMediaError(null)}>
                      <X className="w-4 h-4 text-red-400" />
                    </button>
                  </div>
                )}

                {/* Media grid — video first, then images */}
                {(hasVideo || images.length > 0) && (
                  <div className="mt-6">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <p className="text-sm font-medium text-slate-500">
                          {images.length} photo{images.length !== 1 ? 's' : ''}{hasVideo ? ' + 1 video' : ''}
                        </p>
                        {images.length > 1 && (
                          <p className="text-xs text-slate-400 mt-0.5">Drag to reorder. First image is the cover photo.</p>
                        )}
                      </div>
                      <button
                        onClick={() => document.getElementById('media-upload').click()}
                        className="text-sm font-semibold text-orange-600 hover:text-orange-700 transition-colors"
                      >
                        + Add more
                      </button>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                      {/* Video thumbnail first */}
                      {hasVideo && (
                        <div className="relative group col-span-2 row-span-2">
                          <video
                            src={video ? videoPreviewUrl : existingVideoUrl}
                            className="w-full h-full min-h-[14rem] object-cover rounded-xl border border-slate-200"
                            muted
                            playsInline
                            onMouseOver={(e) => e.target.play()}
                            onMouseOut={(e) => { e.target.pause(); e.target.currentTime = 0; }}
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 rounded-xl transition-colors" />
                          <span className="absolute bottom-2 left-2 px-2 py-1 bg-black/70 text-white text-xs font-medium rounded-lg flex items-center gap-1">
                            <Video className="w-3 h-3" /> Video
                          </span>
                          <button
                            onClick={(e) => { e.stopPropagation(); removeVideo(); }}
                            className="absolute top-2 right-2 w-7 h-7 bg-black/60 hover:bg-red-500 text-white rounded-full sm:opacity-0 sm:group-hover:opacity-100 transition-all flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      {/* Image thumbnails */}
                      {images.map((img, i) => {
                        const src = typeof img === 'string' ? img : img?.preview;
                        if (!src) return null;
                        return (
                          <div
                            key={i}
                            className={`relative group aspect-square ${dragIndex === i ? 'opacity-40' : ''} ${dragOverIndex === i && dragIndex !== i ? 'ring-2 ring-orange-400 rounded-xl' : ''}`}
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
                              className="w-full h-full object-cover rounded-xl border border-slate-200"
                              alt={`upload-${i}`}
                              draggable={false}
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 rounded-xl transition-colors" />
                            <div className="absolute top-2 left-2 flex items-center gap-1">
                              <span className="w-7 h-7 bg-black/60 text-white rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing">
                                <GripVertical className="w-3.5 h-3.5" />
                              </span>
                              {i === 0 && (
                                <span className="px-1.5 py-0.5 bg-orange-500 text-white text-[10px] font-bold rounded-md">Cover</span>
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
                              className="absolute top-2 right-2 w-7 h-7 bg-black/60 hover:bg-red-500 text-white rounded-full sm:opacity-0 sm:group-hover:opacity-100 transition-all flex items-center justify-center"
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
              <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Listing details</h2>
                <p className="text-slate-500 mb-6">Add a title and a short description for the listing.</p>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">Title</label>
                    <input
                      type="text"
                      placeholder="Beautiful family home in..."
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 text-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">Description (Optional)</label>
                    <textarea
                      placeholder="Describe the property..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={5}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none transition-all text-slate-900 resize-none"
                    />
                  </div>

                  {/* Agent Selector (the owner's own listing-agent profiles; not offered to a campaign's manager) */}
                  {!managerMode && <AgentSelector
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

            {/* Error */}
            {errors.step && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 bg-red-50 border border-red-200 rounded-xl p-4 text-center"
              >
                <p className="text-red-700 text-sm font-medium">{errors.step}</p>
              </motion.div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Navigation */}
      <div className="bg-white border-t border-slate-200 sticky bottom-0 z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex justify-between items-center">
            {step > STEPS.ADDRESS ? (
              <button
                onClick={onBack}
                className="px-5 py-3 rounded-xl bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 transition-colors"
              >
                Back
              </button>
            ) : (
              <div />
            )}

            {step < STEPS.TITLE ? (
              <button
                onClick={onNext}
                className="px-8 py-3 bg-gradient-to-r from-[#e48900] to-[#c64500] text-white font-semibold rounded-xl shadow-lg shadow-orange-500/30 hover:shadow-orange-500/50 transition-all"
              >
                Continue
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="px-8 py-3 bg-gradient-to-r from-[#e48900] to-[#c64500] text-white font-semibold rounded-xl shadow-lg shadow-orange-500/30 hover:shadow-orange-500/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Saving Overlay */}
      {isSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-white rounded-2xl p-10 shadow-2xl text-center max-w-md mx-4">
            <div className="w-14 h-14 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-5"></div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">Saving changes...</h2>
            <p className="text-slate-500 text-sm">This will only take a moment.</p>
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
