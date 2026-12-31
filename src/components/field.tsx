import { LIMITS } from "../model";
import { Children, cloneElement, isValidElement, useId } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";

export function Field({ label, hint, children }: FieldProps) {
  const controlId = useId();
  const hintId = `${controlId}-hint`;

  return (
    <div className="field">
      <label htmlFor={controlId}>{label}</label>
      {Children.map(children, (child) =>
        isValidElement<ControlProps>(child) &&
        ["input", "textarea", "select"].includes(String(child.type))
          ? cloneElement(child, {
              id: controlId,
              "aria-describedby": hint ? hintId : undefined,
            })
          : child,
      )}
      {hint && <small id={hintId}>{hint}</small>}
    </div>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  max = LIMITS.duration,
  ...props
}: NumberFieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const id = useId();

  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <div className="unit-input">
        <input
          id={id}
          type="number"
          min="0"
          max={max}
          step="1"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          {...props}
        />
        <span aria-hidden="true">min</span>
      </div>
    </label>
  );
}

type ControlProps = { id?: string; "aria-describedby"?: string };

type FieldProps = {
  label: string;
  hint?: string;
  children: ReactNode;
};

type NumberFieldProps = {
  label: string;
  value: number;
  onChange: (n: number) => void;
  max?: number;
};
