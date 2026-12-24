import React, { useState, useEffect } from 'react';
import { Ride, UserProfile } from '../types';
import { RideCard } from '../components/RideCard';
import { SawaariLogo } from '../components/SawaariLogo';
import { VehicleIcon } from '../components/VehicleIcon';
import { BrowserNotificationPrompt } from '../components/BrowserNotificationPrompt';
import {
  ShieldCheck,
  Search,
  PlusCircle,
  Sparkles,
  ArrowRight,
  Shield,
  Zap
} from 'lucide-react';

interface HomeViewProps {
  currentUser: UserProfile;
  rides: Ride[];
  onSelectRide: (ride: Ride) => void;
  onNavigateTab: (tab: 'search' | 'publish' | 'my-rides', prefill?: { from?: string; to?: string }) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  currentUser,
  rides,
  onSelectRide,
  onNavigateTab,
}) => {
  const [currentTime, setCurrentTime] = useState<number>(Date.now());

  // Periodically refresh current time so rides whose departure time completed auto-remove immediately
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const upcomingRides = rides
    .filter(
      (r) => r.status !== 'completed' && r.status !== 'cancelled'
    )
    .sort(
      (a, b) =>
        new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime()
    )
    .slice(0, 8);

  return (
    <div className="space-y-4 pb-6">
      
      {/* Quick Status & Title */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h2 className="font-heading font-black text-lg text-stone-900 tracking-tight leading-tight">
            Ready for your next Sawaari?
          </h2>
        </div>
        <div className="flex items-center gap-1.5 bg-emerald-100/80 text-emerald-800 text-[10px] font-extrabold px-2.5 py-1 rounded-full border border-emerald-200 shadow-2xs shrink-0 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>Campus Active</span>
        </div>
      </div>

      {/* Local Browser Notification & Departure Alerts Prompt */}
      <BrowserNotificationPrompt />

      {/* Playful & Attractive Hero Card */}
      <div className="bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-500 rounded-3xl p-5 text-white shadow-xl shadow-indigo-500/20 relative overflow-hidden">
        {/* Playful decorative elements */}
        <div className="absolute -right-8 -top-8 w-36 h-36 bg-white/20 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -left-6 -bottom-6 w-28 h-28 bg-violet-400/30 rounded-full blur-xl pointer-events-none" />
        
        {/* Floating brand vehicle sticker */}
        <div className="absolute right-3 top-3 w-24 h-24 bg-[#FBEDE4] rounded-2xl shadow-lg pointer-events-none select-none flex items-center justify-center overflow-hidden border border-white/60">
          <img
            src="/assets/aistudio/Enhsfbrfergreger_f0fa18cc.png"
            alt="Sawaari - Campus Ride-Sharing"
            draggable={false}
            className="w-full h-full object-contain scale-[1.06]"
          />
        </div>

        <div className="relative z-10 space-y-2.5">
          <div className="inline-flex items-center gap-1.5 bg-white/25 backdrop-blur-md px-2.5 py-1 rounded-full text-[11px] font-extrabold tracking-wide border border-white/30 shadow-2xs">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>100% Sharda Agra Verified</span>
          </div>

          <h2 className="font-heading font-extrabold text-2xl leading-tight drop-shadow-xs pr-28">
            Share rides. <br />Save money. Skip autos.
          </h2>

          <p className="text-xs text-indigo-100 font-medium leading-normal drop-shadow-2xs">
            Safe, pocket-friendly daily commutes with verified batchmates.
          </p>

          {/* Quick Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onNavigateTab('search')}
              className="min-h-[44px] py-2.5 px-3 bg-white hover:bg-indigo-50 text-stone-900 font-heading font-extrabold text-xs rounded-2xl shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Search className="w-4 h-4 text-indigo-600 stroke-[2.5] shrink-0" />
              <span>Find a Ride</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('publish')}
              className="min-h-[44px] py-2.5 px-3 bg-stone-950/80 hover:bg-stone-950 text-white font-heading font-extrabold text-xs rounded-2xl shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer border border-white/20 whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4 text-amber-300 stroke-[2.5] shrink-0" />
              <span>Offer a Seat</span>
            </button>
          </div>
        </div>
      </div>

      {/* Popular Campus Commute Shortcuts */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
            <span className="font-heading font-extrabold text-xs text-stone-800">Popular Student Commutes</span>
          </div>
          <span className="text-[10px] text-indigo-600 font-bold whitespace-nowrap">Tap to search</span>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {/* Card 1: Bhagwan Talkies to Sharda University Agra Main Gate */}
          <button
            type="button"
            onClick={() => onNavigateTab('search', { from: 'Bhagwan Talkies', to: 'Sharda University Agra - Main Entrance Gate' })}
            className="p-3.5 bg-white/95 hover:bg-white rounded-2xl border border-amber-200/90 shadow-2xs hover:shadow-xs transition-all text-left flex items-start gap-3 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-base font-bold shrink-0 group-hover:scale-110 transition-transform shadow-2xs">
              🏢
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-stone-900 leading-snug group-hover:text-amber-900 transition-colors">
                Bhagwan Talkies <span className="text-amber-600 font-extrabold mx-0.5">➔</span> Sharda University Agra Main Gate
              </div>
              <div className="flex items-center gap-2 text-[10px] mt-1.5 flex-wrap">
                <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200/70">₹30–35</span>
                <span className="text-stone-400 line-through">₹150 auto</span>
                <span className="text-stone-400 font-medium">• ~12 km</span>
              </div>
            </div>
          </button>

          {/* Card 2: Kargil to Sharda University Agra Main Gate */}
          <button
            type="button"
            onClick={() => onNavigateTab('search', { from: 'Kargil', to: 'Sharda University Agra - Main Entrance Gate' })}
            className="p-3.5 bg-white/95 hover:bg-white rounded-2xl border border-teal-200/90 shadow-2xs hover:shadow-xs transition-all text-left flex items-start gap-3 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-800 flex items-center justify-center text-base font-bold shrink-0 group-hover:scale-110 transition-transform shadow-2xs">
              ⛽
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-stone-900 leading-snug group-hover:text-teal-900 transition-colors">
                Kargil <span className="text-teal-600 font-extrabold mx-0.5">➔</span> Sharda University Agra Main Gate
              </div>
              <div className="flex items-center gap-2 text-[10px] mt-1.5 flex-wrap">
                <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200/70">₹25–30</span>
                <span className="text-stone-400 line-through">₹120 auto</span>
                <span className="text-stone-400 font-medium">• ~9 km</span>
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Vehicle Diversity Highlights */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="p-2.5 bg-gradient-to-b from-white to-rose-50/50 rounded-2xl border border-rose-200/80 shadow-2xs flex flex-col items-center">
          <div className="w-9 h-7 flex items-center justify-center mb-1">
            <VehicleIcon type="bike" className="w-full h-full object-contain" />
          </div>
          <div className="text-[11px] font-extrabold text-stone-900">Motorbike</div>
          <div className="text-[9px] text-rose-700 font-semibold mt-0.5 leading-tight">Quick 1-seat hop</div>
        </div>
        <div className="p-2.5 bg-gradient-to-b from-white to-pink-50/50 rounded-2xl border border-pink-200/80 shadow-2xs flex flex-col items-center">
          <div className="w-9 h-7 flex items-center justify-center mb-1">
            <VehicleIcon type="activa" className="w-full h-full object-contain" />
          </div>
          <div className="text-[11px] font-extrabold text-stone-900">Activas</div>
          <div className="text-[9px] text-pink-800 font-semibold mt-0.5 leading-tight">Easy gate hop</div>
        </div>
        <div className="p-2.5 bg-gradient-to-b from-white to-amber-50/50 rounded-2xl border border-amber-200/80 shadow-2xs flex flex-col items-center">
          <div className="w-9 h-7 flex items-center justify-center mb-1">
            <VehicleIcon type="car" className="w-full h-full object-contain" />
          </div>
          <div className="text-[11px] font-extrabold text-stone-900">Car Pools</div>
          <div className="text-[9px] text-amber-800 font-semibold mt-0.5 leading-tight">AC group comfort</div>
        </div>
      </div>

      {/* Live Campus Rides Feed */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <h3 className="font-heading font-black text-base text-stone-900 leading-tight">
              Upcoming Campus Rides
            </h3>
            <p className="text-[11px] text-stone-500 font-medium truncate">Live seats posted by your college mates</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('search')}
            className="min-h-[34px] text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Explore all</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {upcomingRides.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 border border-stone-200/80 text-center space-y-3 shadow-xs">
            <div className="w-24 h-24 rounded-2xl bg-[#FBEDE4] border border-stone-200 flex items-center justify-center mx-auto shadow-xs overflow-hidden">
              <SawaariLogo variant="badge" className="w-full h-full object-contain" />
            </div>
            <h4 className="font-heading font-extrabold text-base text-stone-900">
              No upcoming rides right now
            </h4>
            <p className="text-xs text-stone-500 max-w-xs mx-auto">
              Be the campus hero! Offer an empty seat from campus to Agra Cantt, Raja Ki Mandi, or ISBT.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('publish')}
              className="py-2.5 px-5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-extrabold text-xs rounded-2xl shadow-md transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Publish First Ride</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {upcomingRides.map((ride) => (
              <RideCard
                key={ride.id}
                ride={ride}
                onClick={() => onSelectRide(ride)}
                isOwner={ride.driverId === currentUser.id}
                viewerGender={currentUser.gender}
              />
            ))}
          </div>
        )}
      </div>

    </div>
  );
};
