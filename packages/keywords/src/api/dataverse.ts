import { useFetchDatasetQuery } from "@aet-dv/dataverse";
import { reverseKeywordFormatter } from "../helpers";
import type { KeywordsFormState } from "../slice";
import { useMemo } from "react";

export interface DataverseResponse {
  data: {
    latestVersion: {
      metadataBlocks: {
        citation: {
          fields: {
            typeName: string;
            value: KeywordField[];
          }[];
        };
      };
    };
  };
};

export interface KeywordField {
  keywordValue: {
    typeName: string;
    value: string;
  };
  keywordTermURI: {
    typeName: string;
    value: string;
  };
  keywordVocabulary: {
    typeName: string;
    value: string;
  };
  keywordVocabularyURI: {
    typeName: string;
    value: string;
  };
}

interface DataverseContent {
  title: string;
  subtitle: string;
  description: string;
}

const extractKeywords = (
  response: DataverseResponse | undefined
): KeywordsFormState | undefined => {
  const keywordField = response?.data?.latestVersion.metadataBlocks.citation.fields.find(
    (field) => field.typeName === "keyword"
  );
  // `value` is a union across citation fields, so narrow it here
  return keywordField
    ? reverseKeywordFormatter(keywordField.value as KeywordField[])
    : undefined;
};

const extractContent = (
  response: DataverseResponse | undefined
): DataverseContent | undefined => {
  const titleField = response?.data?.latestVersion.metadataBlocks.citation.fields.find(
    (field) => field.typeName === "title"
  );
  const subTitleField = response?.data?.latestVersion.metadataBlocks.citation.fields.find(
    (field) => field.typeName === "subtitle"
  );
  const descriptionField = response?.data?.latestVersion.metadataBlocks.citation.fields.find(
    (field) => field.typeName === "dsDescription"
  );
  return {
    title: typeof titleField?.value === "string" ? titleField.value : "",
    subtitle: typeof subTitleField?.value === "string" ? subTitleField.value : "",
    description: descriptionField?.value.map((field: any) => field.dsDescriptionValue.value).join(" ") ?? ""
  };
};

export const useFetchDataverseQuery = (args: { apiToken: string | null; doi: string | null }, { skip }: { skip?: boolean }) => {
  const result = useFetchDatasetQuery(args, { skip });
  const keywords = useMemo(() => extractKeywords(result.data), [result.data]);
  const content = useMemo(() => extractContent(result.data), [result.data]);
  return { ...result, data: { keywords, content } };
};