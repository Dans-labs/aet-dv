import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

export interface AutoSuggestResponse {

}

export const autoSuggestApi = createApi({
  reducerPath: "autoSuggestKeywords",
  baseQuery: fetchBaseQuery({
    baseUrl: import.meta.env.VITE_AUTO_SUGGEST_API_URL,
  }),
  endpoints: (build) => ({
    generateKeywords: build.query({
      query: ({ title, subtitle, description}) => {
        return {
          url: `?title=${title}&subtitle=${subtitle}&description=${description}`,
        };
      },
      transformResponse: (response: AutoSuggestResponse, _meta, _arg) => {
        // Return an empty array when no results, which is what the Autocomplete field expects
        return response ?? [];
      },
    }),
  }),
});

export const { useGenerateKeywordsQuery } = autoSuggestApi;
