import { useState } from "react";
import Autocomplete from "@mui/material/Autocomplete";
import TextField from "@mui/material/TextField";
import {
  memberOptionLabel,
  useMemberOptions,
  type MemberOption,
} from "../../../../lib/use-member-options";

interface ResponsibleMemberFieldProps {
  readonly authFetch: Parameters<typeof useMemberOptions>[0];
  readonly value: MemberOption | null;
  readonly onChange: (member: MemberOption | null) => void;
  readonly error: string;
  readonly disabled: boolean;
}

/**
 * Busca do membro que vai assumir como responsável. O valor é sempre um
 * membro escolhido na lista, nunca o texto digitado: sem escolha, o
 * formulário não tem `memberId` para mandar.
 */
export default function ResponsibleMemberField({
  authFetch,
  value,
  onChange,
  error,
  disabled,
}: ResponsibleMemberFieldProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const { results, loading, error: searchError } = useMemberOptions(authFetch, query);
  // O membro já escolhido continua na lista quando a busca seguinte não o traz.
  const options =
    value && !results.some((member) => member.id === value.id) ? [value, ...results] : results;

  return (
    <Autocomplete<MemberOption, false, false, false>
      id="responsible-member"
      fullWidth
      value={value}
      options={options}
      getOptionLabel={memberOptionLabel}
      filterOptions={(currentOptions) => currentOptions}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      onChange={(_, member) => onChange(member)}
      onInputChange={(_, text, reason) => {
        // "reset" é o campo recebendo o rótulo do membro escolhido, não uma busca.
        if (reason !== "reset") setQuery(text);
      }}
      loading={loading}
      loadingText="Buscando…"
      noOptionsText="Nenhum membro encontrado."
      disabled={disabled}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Novo responsável"
          required
          autoFocus
          error={Boolean(error || searchError)}
          helperText={
            error || searchError || "Busque por nome ou handle do GitHub e escolha na lista."
          }
        />
      )}
    />
  );
}
