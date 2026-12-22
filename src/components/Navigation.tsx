import React from 'react';
import { Home, Search, PlusCircle, Car, User } from 'lucide-react';

export type NavigationTab = 'home' | 'search' | 'publish' | 'my-rides' | 'profile';

interface NavigationProps {
  activeTab: NavigationTab;
  onChangeTab: (tab: NavigationTab) => void;
  pendingRequestsCount?: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onChangeTab,
  pendingRequestsCount = 0,
}) => {
  const tabs: {
    id: NavigationTab;
    label: string;
    icon: React.ReactNode;
    isAction?: boolean;
    badge?: number;
  }[] = [
    {
      id: 'home',
      label: 'Home',
      icon: <Home className="w-5 h-5" />,
    },
    {
      id: 'search',
      label: 'Find Ride',
      icon: <Search className="w-5 h-5" />,
    },
    {
      id: 'publish',
      label: 'Publish',
      icon: <PlusCircle className="w-6 h-6" />,
      isAction: true,
    },
    {
      id: 'my-rides',
      label: 'My Rides',
      icon: <Car className="w-5 h-5" />,
      badge: pendingRequestsCount,
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: <User className="w-5 h-5" />,
    },
  ];

  return (
    <nav className="mobile-fixed-frame bottom-0 z-40 bg-white/95 backdrop-blur-lg border-t border-indigo-100/90 pt-1.5 pb-safe px-2 shadow-xl">
      <div className="grid grid-cols-5 items-end gap-0.5">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;

          if (tab.isAction) {
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className="flex flex-col items-center justify-center -mt-5 group cursor-pointer min-h-[44px]"
              >
                <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-indigo-600 via-violet-600 to-sky-500 text-white flex items-center justify-center shadow-lg shadow-indigo-500/35 ring-4 ring-white group-active:scale-95 transition-transform duration-200">
                  <PlusCircle className="w-6 h-6 stroke-[2.5]" />
                </div>
                <span className="text-[10px] font-extrabold text-indigo-600 mt-1 tracking-tight whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`flex flex-col items-center justify-center min-h-[44px] py-1 px-1 rounded-2xl transition-colors duration-200 cursor-pointer relative active:scale-95 ${
                isActive
                  ? 'text-indigo-600 font-extrabold bg-indigo-50/90'
                  : 'text-stone-400 hover:text-stone-700 hover:bg-stone-50'
              }`}
            >
              <div className="relative">
                {tab.icon}
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 bg-gradient-to-r from-indigo-600 to-rose-500 text-white text-[9px] font-black rounded-full flex items-center justify-center shadow-xs tabular-nums">
                    {tab.badge}
                  </span>
                ) : null}
              </div>
              <span className={`text-[10px] mt-0.5 tracking-tight whitespace-nowrap ${isActive ? 'font-extrabold text-indigo-600' : 'font-semibold text-stone-500'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
