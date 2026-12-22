import React from 'react';
import { VehicleType } from '../types';

interface VehicleIconProps {
  type: VehicleType | 'bike' | 'activa' | 'car';
  className?: string;
  size?: number | string;
}

export const VehicleIcon: React.FC<VehicleIconProps> = ({
  type,
  className = 'w-10 h-10',
}) => {
  if (type === 'bike') {
    // Sporty Red Motorbike with Cyan Windshield and Black Wheels with Red Rim
    return (
      <svg
        viewBox="0 0 64 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="Motorbike"
      >
        {/* Rear Wheel */}
        <circle cx="16" cy="33" r="10" fill="#1e293b" />
        <circle cx="16" cy="33" r="7" fill="#ef4444" />
        <circle cx="16" cy="33" r="4" fill="#0f172a" />
        <circle cx="16" cy="33" r="1.5" fill="#f8fafc" />

        {/* Front Wheel */}
        <circle cx="48" cy="33" r="10" fill="#1e293b" />
        <circle cx="48" cy="33" r="7" fill="#ef4444" />
        <circle cx="48" cy="33" r="4" fill="#0f172a" />
        <circle cx="48" cy="33" r="1.5" fill="#f8fafc" />

        {/* Rear swingarm & suspension */}
        <path d="M16 33L26 31L23 25Z" fill="#64748b" />
        <path d="M18 31L26 24" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" />

        {/* Engine / Mechanical Block */}
        <rect x="23" y="26" width="14" height="10" rx="3" fill="#334155" />
        <circle cx="28" cy="31" r="3" fill="#475569" />
        {/* Exhaust pipe */}
        <path d="M25 33L13 35" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
        <path d="M13 35H11" stroke="#f97316" strokeWidth="2" strokeLinecap="round" />

        {/* Front Fork */}
        <path d="M48 33L40 18" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />

        {/* Main Red Sportbike Body & Tank */}
        <path
          d="M17 22
             C19 20, 23 20, 26 21
             L31 22
             C33 19, 37 17, 41 18
             C43 18.5, 45 20, 46 22
             L47 25
             C47 27, 43 28, 38 28
             L25 28
             C21 28, 18 26, 17 22Z"
          fill="#ef4444"
        />
        {/* Tank top highlight */}
        <path d="M33 19C35 18, 38 18, 41 19" stroke="#fca5a5" strokeWidth="1.5" strokeLinecap="round" />

        {/* Cyan Windscreen / Fairing */}
        <path
          d="M40 18
             L43 12
             C44.5 10, 46 10, 47 12
             L49 18
             C47 17.5, 43 17.5, 40 18Z"
          fill="#38bdf8"
        />
        {/* Windscreen gloss reflection */}
        <path d="M44 12L46 15" stroke="#e0f2fe" strokeWidth="1" strokeLinecap="round" />

        {/* Handlebar Grip */}
        <rect x="38" y="16" width="4" height="2" rx="1" fill="#0f172a" />

        {/* Sport Seat (Black) */}
        <path
          d="M20 22
             C22 20.5, 25 20.5, 28 21.5
             L28 24
             L20 23.5Z"
          fill="#0f172a"
        />

        {/* Rear Cowl / Tail */}
        <path
          d="M16 23
             L21 21
             L21 24
             L16 25Z"
          fill="#dc2626"
        />

        {/* Front Headlamp dot */}
        <path d="M48 22L49 24" stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (type === 'activa') {
    // Red/Magenta Vintage Activa Scooter with Black Seat & Black Wheels
    return (
      <svg
        viewBox="0 0 64 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="Activa"
      >
        {/* Rear Wheel */}
        <circle cx="18" cy="35" r="8" fill="#1e293b" />
        <circle cx="18" cy="35" r="5" fill="#e2e8f0" />
        <circle cx="18" cy="35" r="2.5" fill="#e11d48" />

        {/* Front Wheel */}
        <circle cx="46" cy="35" r="8" fill="#1e293b" />
        <circle cx="46" cy="35" r="5" fill="#e2e8f0" />
        <circle cx="46" cy="35" r="2.5" fill="#e11d48" />

        {/* Rear Engine Bulbous Cowl */}
        <path
          d="M13 32
             C12 28, 14 24, 18 22
             C22 20, 27 20, 31 23
             L31 34
             L21 34
             C19 32, 16 32, 13 32Z"
          fill="#e11d48"
        />
        {/* Cowl highlight */}
        <path
          d="M18 23
             C22 22, 26 22, 28 24"
          stroke="#fda4af"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Floorboard / Deck */}
        <path d="M30 33H40V36H30Z" fill="#334155" />
        <path d="M30 31H39L38 33H30Z" fill="#be123c" />

        {/* Rear Luggage Carrier / Grab Rail */}
        <path d="M14 23H11V25H14" stroke="#64748b" strokeWidth="1.5" strokeLinecap="round" />

        {/* Black Cushioned Seat */}
        <rect x="18" y="19" width="13" height="4.5" rx="2" fill="#0f172a" />
        <path d="M19 20H30" stroke="#334155" strokeWidth="1" strokeLinecap="round" />

        {/* Front Apron / Legshield */}
        <path
          d="M38 33
             L41 22
             C42 18, 43 15, 45 14
             L46 14
             C47 16, 46 22, 43 33Z"
          fill="#e11d48"
        />

        {/* Front Mudguard */}
        <path
          d="M43 27
             C45 27, 49 29, 50 33
             L46 33
             C45 30, 44 28, 43 27Z"
          fill="#be123c"
        />

        {/* Handlebar & Headlight Pod */}
        <path
          d="M44 14
             L45 11
             C45 10, 47 10, 47 11
             L47 14Z"
          fill="#e11d48"
        />
        {/* Handlebar Grips */}
        <rect x="42" y="11" width="6" height="2" rx="1" fill="#0f172a" />
        {/* Headlamp Lens */}
        <circle cx="47" cy="12.5" r="1.5" fill="#fef08a" />

        {/* Rearview Mirror */}
        <path d="M43 11L41 7" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="41" cy="7" r="1.5" fill="#e11d48" stroke="#0f172a" strokeWidth="1" />
      </svg>
    );
  }

  // Car Pool (Red Station Wagon / SUV with Cyan Windows & Black Wheels)
  return (
    <svg
      viewBox="0 0 64 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Car Pool"
    >
      {/* Rear Wheel */}
      <circle cx="18" cy="35" r="7.5" fill="#1e293b" />
      <circle cx="18" cy="35" r="4.5" fill="#cbd5e1" />
      <circle cx="18" cy="35" r="2" fill="#0f172a" />

      {/* Front Wheel */}
      <circle cx="46" cy="35" r="7.5" fill="#1e293b" />
      <circle cx="46" cy="35" r="4.5" fill="#cbd5e1" />
      <circle cx="46" cy="35" r="2" fill="#0f172a" />

      {/* Roof Rack / Luggage Rails */}
      <path d="M22 13H41" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
      <line x1="25" y1="13" x2="25" y2="15" stroke="#334155" strokeWidth="1.5" />
      <line x1="38" y1="13" x2="38" y2="15" stroke="#334155" strokeWidth="1.5" />

      {/* Main Car Body Profile */}
      <path
        d="M10 33
           C9 33, 8 32, 8 30
           L9 24
           C9 23, 11 21, 14 20
           L21 15
           C22 14, 24 14, 26 14
           L40 14
           C42 14, 44 16, 45 18
           L49 22
           L54 24
           C56 25, 56 27, 56 29
           L55 33
           H49
           C49 31, 47 29, 44 29
           C41 29, 39 31, 39 33
           H25
           C25 31, 23 29, 20 29
           C17 29, 15 31, 15 33
           Z"
        fill="#ef4444"
      />

      {/* Undercarriage dark trim */}
      <path d="M8 32H14M22 32H42M50 32H56" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />

      {/* Cyan Windshield & Windows */}
      {/* Front Windshield */}
      <path
        d="M43 16
           L47 21
           H37
           V16
           Z"
        fill="#38bdf8"
      />
      {/* Middle/Rear Passenger Windows */}
      <path
        d="M34 16
           H23
           L18 21
           H34
           Z"
        fill="#38bdf8"
      />
      {/* Glass reflections */}
      <path d="M24 17L21 20" stroke="#f0f9ff" strokeWidth="1" strokeLinecap="round" />
      <path d="M42 17L44 20" stroke="#f0f9ff" strokeWidth="1" strokeLinecap="round" />

      {/* Front Headlight (Yellow) */}
      <path d="M53 25H56V28H53Z" fill="#facc15" />
      {/* Rear Taillight */}
      <path d="M8 25H10V28H8Z" fill="#7f1d1d" />

      {/* Door handle accent */}
      <line x1="33" y1="24" x2="36" y2="24" stroke="#7f1d1d" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="24" y1="24" x2="27" y2="24" stroke="#7f1d1d" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
};

export default VehicleIcon;
