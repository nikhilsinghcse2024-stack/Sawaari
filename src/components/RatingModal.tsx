import React, { useState, useRef } from 'react';
import { api, formatFriendlyErrorMessage } from '../api';
import { X, Star, CheckCircle2, ShieldCheck } from 'lucide-react';

interface RatingModalProps {
  rideId: string;
  fromUserId: string;
  toUserId: string;
  toUserName: string;
  toUserRole: string;
  onClose: () => void;
  onSuccess: (updatedUser?: any) => void;
}

export const RatingModal: React.FC<RatingModalProps> = ({
  rideId,
  fromUserId,
  toUserId,
  toUserName,
  toUserRole,
  onClose,
  onSuccess,
}) => {
  const [stars, setStars] = useState<number>(5);
  const [hoverStars, setHoverStars] = useState<number | null>(null);
  const [comment, setComment] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [updatedStats, setUpdatedStats] = useState<{ rating: number; ratingCount: number; completedRidesCount: number } | null>(null);

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      setLoading(true);
      setError(null);
      const res = await api.submitRating({
        rideId,
        fromUserId,
        toUserId,
        stars,
        comment,
      });
      if (res.user) {
        setUpdatedStats({
          rating: res.user.rating,
          ratingCount: res.user.ratingCount,
          completedRidesCount: res.user.completedRidesCount,
        });
      }
      setSubmitted(true);
      setTimeout(() => {
        onSuccess(res.user);
        onClose();
      }, 1500);
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-5 relative border border-stone-200 text-center">
        
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700"
        >
          <X className="w-5 h-5" />
        </button>

        {submitted ? (
          <div className="py-5 space-y-3">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto text-2xl">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="font-heading font-bold text-lg text-stone-900">
              Rating Submitted!
            </h3>
            <p className="text-xs text-stone-600">
              Your feedback has been verified and {toUserName.split(' ')[0]}'s profile updated in real-time.
            </p>
            {updatedStats && (
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-3 flex items-center justify-around text-xs mt-2">
                <div className="text-center">
                  <div className="font-mono font-bold text-amber-600 flex items-center justify-center gap-0.5">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    <span>{updatedStats.rating.toFixed(1)}</span>
                  </div>
                  <div className="text-[10px] text-stone-400 uppercase font-semibold">Average</div>
                </div>
                <div className="h-6 w-px bg-stone-200" />
                <div className="text-center">
                  <div className="font-mono font-bold text-stone-800">{updatedStats.ratingCount}</div>
                  <div className="text-[10px] text-stone-400 uppercase font-semibold">Reviews</div>
                </div>
                <div className="h-6 w-px bg-stone-200" />
                <div className="text-center">
                  <div className="font-mono font-bold text-emerald-700">{updatedStats.completedRidesCount}</div>
                  <div className="text-[10px] text-stone-400 uppercase font-semibold">Completed</div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mx-auto text-xl shadow-xs">
              ⭐
            </div>

            <div>
              <span className="text-[11px] font-bold text-stone-400 uppercase tracking-wider">
                Mutual Campus Feedback
              </span>
              <h3 className="font-heading font-bold text-base text-stone-900 mt-0.5">
                How was your ride with {toUserName}?
              </h3>
              <p className="text-xs text-stone-500 mt-1">
                Your rating is blind & independent to ensure genuine peer feedback.
              </p>
            </div>

            {/* Interactive 5 Stars */}
            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((s) => {
                const isFilled = (hoverStars !== null ? hoverStars : stars) >= s;
                return (
                  <button
                    key={s}
                    type="button"
                    onMouseEnter={() => setHoverStars(s)}
                    onMouseLeave={() => setHoverStars(null)}
                    onClick={() => setStars(s)}
                    className="p-1 transition-transform hover:scale-110 cursor-pointer"
                  >
                    <Star
                      className={`w-7 h-7 ${
                        isFilled
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-stone-300'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="text-xs font-bold text-amber-700">
              {stars === 5 && '🌟 Exceptional & punctual!'}
              {stars === 4 && '👍 Great ride & smooth communication.'}
              {stars === 3 && '👌 Good average ride.'}
              {stars === 2 && '⚠️ Disappointing experience.'}
              {stars === 1 && '🚨 Unsafe or unacceptable behavior.'}
            </div>

            <div>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={`Share an optional review for ${toUserName.split(' ')[0]} (punctuality, friendliness, driving comfort)...`}
                rows={3}
                className="w-full p-3 bg-stone-50 rounded-2xl border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-600 font-medium">{error}</p>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={handleSubmit}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-heading font-bold rounded-2xl shadow-md transition-colors cursor-pointer text-sm"
            >
              {loading ? 'Submitting...' : 'Submit Verified Rating'}
            </button>
          </div>
        )}

      </div>
    </div>
  );
};
