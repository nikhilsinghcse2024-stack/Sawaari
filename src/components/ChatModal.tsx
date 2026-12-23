import React, { useState, useEffect, useRef } from 'react';
import { ChatMessage, UserProfile } from '../types';
import { api } from '../api';
import { X, Send, CreditCard, ShieldCheck, Check, Sparkles } from 'lucide-react';

interface ChatModalProps {
  rideId: string;
  currentUser: UserProfile;
  partnerId: string;
  partnerName: string;
  onClose: () => void;
}

export const ChatModal: React.FC<ChatModalProps> = ({
  rideId,
  currentUser,
  partnerId,
  partnerName,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setLoading(true);
    const unsubscribe = api.listenToRideMessages(
      rideId,
      (msgs) => {
        setMessages(msgs);
        setLoading(false);
      },
      currentUser.id
    );
    return () => unsubscribe();
  }, [rideId, currentUser.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (messageText?: string) => {
    const toSend = messageText || text;
    if (!toSend.trim() || sending) return;

    try {
      setSending(true);
      await api.sendChatMessage({
        rideId,
        senderId: currentUser.id,
        senderName: currentUser.name,
        receiverId: partnerId,
        text: toSend.trim(),
      });
      if (!messageText) setText('');
    } catch (err) {
      console.error('Failed to send message:', err);
    } finally {
      setSending(false);
    }
  };

  const handleShareUpi = () => {
    const upi = currentUser.upiId || `${currentUser.email.split('@')[0]}@okaxis`;
    handleSend(`💳 For fuel split, you can send to my UPI ID: ${upi}`);
  };

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/50 backdrop-blur-xs flex items-end justify-center">
      <div className="bg-white rounded-t-3xl w-full shadow-2xl overflow-hidden h-[88dvh] flex flex-col border-t border-stone-200 pb-safe">
        <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
        {/* Chat Header */}
        <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center text-sm shadow-xs">
              {partnerName.charAt(0)}
            </div>
            <div>
              <h3 className="font-heading font-bold text-sm text-stone-900 flex items-center gap-1">
                <span>{partnerName}</span>
                <span className="text-[10px] text-emerald-600 bg-emerald-100 px-1 py-0.2 rounded font-bold">
                  ✓ Verified
                </span>
              </h3>
              <p className="text-[11px] text-stone-500 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                <span>Confirmed Sawaari ride chat</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 hover:text-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick UPI Share Banner */}
        <div className="bg-amber-50/70 px-4 py-2 border-b border-amber-200/50 flex items-center justify-between text-xs text-amber-900 shrink-0">
          <span className="font-medium text-[11px]">Peer Fuel Sharing (No commission)</span>
          <button
            type="button"
            onClick={handleShareUpi}
            className="text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-100 px-2 py-0.5 rounded-md hover:bg-amber-200 transition-colors flex items-center gap-1"
          >
            <CreditCard className="w-3 h-3" />
            <span>Send my UPI ID</span>
          </button>
        </div>

        {/* Messages List */}
        <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-stone-50/40">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-stone-400">
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-stone-400 space-y-2">
              <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center text-xl">
                💬
              </div>
              <p className="text-xs font-medium text-stone-600">No messages yet.</p>
              <p className="text-[11px] text-stone-400">
                Say hello to {partnerName.split(' ')[0]} to coordinate your campus pickup point and timing!
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderId === currentUser.id;
              const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs leading-relaxed ${
                      isMine
                        ? 'bg-indigo-600 text-white rounded-br-xs'
                        : 'bg-white text-stone-800 border border-stone-200/80 rounded-bl-xs'
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className="text-[10px] text-stone-400 mt-0.5 px-1">{time}</span>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-3 bg-white border-t border-stone-200 shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`Message ${partnerName.split(' ')[0]}...`}
              className="flex-1 px-4 py-2.5 bg-stone-100 rounded-full text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-300"
            />
            <button
              type="submit"
              disabled={!text.trim() || sending}
              className="p-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors cursor-pointer shadow-xs"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

      </div>
    </div>
  );
};
