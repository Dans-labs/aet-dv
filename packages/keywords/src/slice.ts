import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type Keyword = {
  label: string;
  value: string;
  warning?: boolean;
  source?: "dataverse" | "autoSuggest";
}

export type KeywordsFormState = {
  wikidata: Keyword[];
  gettyAat: Keyword[];
  geonames: Keyword[];
  elsst: Keyword[];
  narcis: Keyword[];
  dansCollectionsSsh: Keyword[];
};

export type KeywordSource = keyof KeywordsFormState;

type SliceState = {
  fields: KeywordsFormState;
  initialized: { dataverse: boolean; autoSuggest: boolean };
};

export type KeywordState = { keywords: SliceState };

const emptyFields: KeywordsFormState = {
  wikidata: [], gettyAat: [], geonames: [], elsst: [], narcis: [], dansCollectionsSsh: [],
};

const initialState: SliceState = {
  fields: emptyFields,
  initialized: { dataverse: false, autoSuggest: false },
};

export const keywordsSlice = createSlice({
  name: "keywords",
  initialState,
  reducers: {
    setField<K extends keyof KeywordsFormState>(
      state: SliceState,
      action: PayloadAction<{ field: K; value: KeywordsFormState[K] }>
    ) {
      state.fields[action.payload.field] = action.payload.value;
    },
    // merge incoming keywords per source, skipping values already present, and mark the source as done
    hydrate(
      state,
      action: PayloadAction<{ source: "dataverse" | "autoSuggest"; data: Partial<KeywordsFormState> }>
    ) {
      const { source, data } = action.payload;
      for (const key of Object.keys(data) as KeywordSource[]) {
        const existing = state.fields[key];
        const incoming = (data[key] ?? []).filter(k => !existing.some(e => e.value === k.value));
        state.fields[key] = [...existing, ...incoming.map(k => ({ ...k, source }))];
      }
      state.initialized[source] = true;
    },
    resetFields(state) {
      state.fields = emptyFields; // keep flags so a reset doesn't trigger a refetch
    },
  },
});

export const { setField, hydrate, resetFields } = keywordsSlice.actions;

export const getField = <K extends keyof KeywordsFormState>(field: K) =>
  (state: KeywordState) => state.keywords.fields[field];
export const getFields = () => (state: KeywordState) => state.keywords.fields;
export const getInitialized = (state: KeywordState) => state.keywords.initialized;

export default keywordsSlice.reducer;