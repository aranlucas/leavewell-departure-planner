import { useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";

export default function Dialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  const closeFromBackdrop = useEffectEvent((event: MouseEvent) => {
    if (event.target === ref.current) {
      onClose();
    }
  });

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog?.addEventListener("click", closeFromBackdrop);
    }

    return () => {
      dialog?.removeEventListener("click", closeFromBackdrop);
      dialog?.close();

      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      closedby="any"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-inner">
        <div className="section-heading">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};
