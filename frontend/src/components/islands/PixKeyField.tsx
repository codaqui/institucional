// Campo de chave PIX dos pedidos de reembolso (membro e despesa de evento).
import { useState } from "react";
import type { JSX } from "react";
import TextField from "@mui/material/TextField";
import {
  looksLikePixKey,
  PIX_KEY_ERROR,
  PIX_KEY_HINT,
  PIX_KEY_MAX_LENGTH,
} from "../../lib/pix-key";

interface PixKeyFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly size?: "small" | "medium";
}

export default function PixKeyField({ value, onChange, size }: PixKeyFieldProps): JSX.Element {
  // O erro só aparece depois que a pessoa sai do campo, para não acusar no meio da digitação.
  const [touched, setTouched] = useState(false);
  const invalid = touched && value.trim() !== "" && !looksLikePixKey(value);

  return (
    <TextField
      label="Chave PIX"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => setTouched(true)}
      required
      fullWidth
      size={size}
      error={invalid}
      helperText={invalid ? PIX_KEY_ERROR : PIX_KEY_HINT}
      autoComplete="off"
      slotProps={{ htmlInput: { maxLength: PIX_KEY_MAX_LENGTH } }}
    />
  );
}
