import React, { useEffect } from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Operate-mode Motion presets (per Impeccable animate.md & Motion for React).
 * Routine controls stay 120-200ms so counter billing never waits on choreography.
 */
export const OPERATE_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 36,
  mass: 0.72,
};

export const OPERATE_EASE: Transition = {
  duration: 0.16,
  ease: [0.22, 1, 0.36, 1],
};

interface MotionModalProps {
  open: boolean;
  onClose?: () => void;
  ariaLabel: string;
  maxWidth?: number;
  cardClassName?: string;
  children: React.ReactNode;
}

export const MotionModal: React.FC<MotionModalProps> = ({
  open,
  onClose,
  ariaLabel,
  maxWidth = 520,
  cardClassName,
  children,
}) => {
  useEffect(() => {
    if (!open || !onClose) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={(e) => {
            if (e.target === e.currentTarget && onClose) onClose();
          }}
        >
          <motion.div
            className={cn('modal-card relative', cardClassName)}
            style={{ maxWidth }}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={OPERATE_SPRING}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
