import { useMemo, useState } from "react";
import Autocomplete from "@mui/material/Autocomplete";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useAuth } from "../../../../lib/use-auth";
import { memberOptionLabel, useMemberOptions } from "../../../../lib/use-member-options";
import type { ProjectMemberOption } from "./project-form";

interface ProjectMentorFieldsProps {
  readonly mentor: ProjectMemberOption | null;
  readonly coMentors: ProjectMemberOption[];
  readonly onChange: (
    mentor: ProjectMemberOption | null,
    coMentors: ProjectMemberOption[],
  ) => void;
  readonly disabled?: boolean;
}

export default function ProjectMentorFields({
  mentor,
  coMentors,
  onChange,
  disabled = false,
}: ProjectMentorFieldsProps): React.JSX.Element {
  const { authFetch } = useAuth();
  const [query, setQuery] = useState("");
  const { results, loading, error: searchError } = useMemberOptions(authFetch, query);

  const options = useMemo(() => {
    const byId = new Map<string, ProjectMemberOption>();
    for (const member of [
      ...results,
      ...coMentors,
      ...(mentor ? [mentor] : []),
    ]) {
      byId.set(member.id, member);
    }
    return [...byId.values()];
  }, [results, mentor, coMentors]);

  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
      <Autocomplete<ProjectMemberOption, false, false, false>
        fullWidth
        value={mentor}
        options={options}
        getOptionLabel={memberOptionLabel}
        filterOptions={(currentOptions) => currentOptions}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        onChange={(_, value) =>
          onChange(
            value,
            coMentors.filter((member) => member.id !== value?.id),
          )
        }
        onInputChange={(_, value) => setQuery(value)}
        loading={loading}
        disabled={disabled}
        renderInput={(params) => (
          <TextField
            {...params}
            label="Mentor principal"
            helperText={searchError || "Busque por nome ou handle."}
            error={Boolean(searchError)}
          />
        )}
      />
      <Autocomplete<ProjectMemberOption, true, false, false>
        fullWidth
        multiple
        value={coMentors}
        options={options}
        getOptionLabel={memberOptionLabel}
        filterOptions={(currentOptions) => currentOptions}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        onChange={(_, value) =>
          onChange(
            mentor,
            value.filter((member) => member.id !== mentor?.id),
          )
        }
        onInputChange={(_, value) => setQuery(value)}
        loading={loading}
        disabled={disabled}
        renderInput={(params) => (
          <TextField
            {...params}
            label="Co-mentores"
            helperText={searchError || "Opcional; busque por nome ou handle."}
            error={Boolean(searchError)}
          />
        )}
      />
    </Stack>
  );
}
