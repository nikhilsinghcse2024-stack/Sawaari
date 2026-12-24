import React from 'react';
import { VehicleType } from '../types';
import { VehicleIcon } from './VehicleIcon';

interface VehicleSelectorProps {
  selected: VehicleType;
  onChange: (type: VehicleType) => void;
}

export const VehicleSelector: React.FC<VehicleSelectorProps> = ({ selected, onChange }) => {
  const options: {
    type: VehicleType;
    title: string;
    subtitle: string;
    seatsInfo: string;
    badge: string;
    bgGrad: string;
    borderColor: string;
  }[] = [
    {
      type: 'bike',
      title: 'Motorbike',
      subtitle: 'Fast campus commute',
      seatsInfo: 'Max 1 seat available',
      badge: '1 Seat',
      bgGrad: 'from-rose-50 to-orange-50',
      borderColor: 'border-rose-500',
    },
    {
      type: 'activa',
      title: 'Activa',
      subtitle: 'Breeze through campus gates',
      seatsInfo: 'Max 1 seat available',
      badge: '1 Seat',
      bgGrad: 'from-pink-50 to-rose-50',
      borderColor: 'border-pink-500',
    },
    {
      type: 'car',
      title: 'Car',
      subtitle: 'Comfortable group ride with AC',
      seatsInfo: '3 - 4 seats available',
      badge: '3-4 Seats',
      bgGrad: 'from-amber-50/70 to-rose-50',
      borderColor: 'border-rose-500',
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-2.5">
      {options.map((opt) => {
        const isSelected = selected === opt.type;
        return (
          <button
            key={opt.type}
            type="button"
            onClick={() => onChange(opt.type)}
            className={`text-left p-3 rounded-2xl border-2 transition-all duration-200 flex items-center gap-3 cursor-pointer relative overflow-hidden group active:scale-[0.98] ${
              isSelected
                ? `bg-white shadow-md ${opt.borderColor} ring-2 ring-rose-200/70`
                : 'bg-white/80 hover:bg-white border-stone-200 hover:border-rose-300 shadow-2xs'
            }`}
          >
            <div className={`p-2 rounded-2xl bg-gradient-to-br ${opt.bgGrad} border border-white shadow-xs shrink-0 flex items-center justify-center`}>
              {opt.type === 'activa' ? (
                <img
                  src="/assets/aistudio/Scooter-Photoroom_aeb041bb.png"
                  alt="Activa"
                  className="w-11 h-9 object-contain"
                />
              ) : (
                <VehicleIcon type={opt.type} className="w-11 h-9 object-contain" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-heading font-extrabold text-sm text-stone-900 leading-tight">
                  {opt.title}
                </h4>
                {isSelected ? (
                  <span className="bg-gradient-to-r from-rose-600 to-red-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow-xs shrink-0">
                    Selected ✓
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-stone-600 bg-stone-100 px-2 py-0.5 rounded-full shrink-0">
                    {opt.badge}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-stone-500 mt-0.5 truncate">{opt.subtitle}</p>
              <div className="text-[10px] font-bold text-rose-700 mt-0.5">
                {opt.seatsInfo}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};
