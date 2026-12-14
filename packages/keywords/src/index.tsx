import { getFields, setField, hydrate, getInitialized, type KeywordSource, type Keyword } from "./slice";
import { useDebounce } from "use-debounce";
import { useEffect, useState } from "react";
import { useFetchDatastationsTermQuery } from "./api/datastationsVocabs";
import { useFetchGeonamesFreeTextQuery } from "./api/geonames";
import { useGenerateKeywordsQuery } from "./api/autoSuggest";
import { useFetchWikidataQuery } from "./api/wikidata";
import { useFetchDataverseQuery } from "./api/dataverse";
import { AutocompleteAPIField } from "@aet-dv/inputs";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { TabHeader, SubHeader, BoxWrap } from "@aet-dv/layout";
import { Submit } from "@aet-dv/inputs";
import { useApiToken } from "@aet-dv/wrapper";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";
import { vocabMap, keywordFormatter } from "./helpers";
import { useStoreHooks } from "@aet-dv/shared-store";
import type { KeywordState } from "./slice";
import { useSubmitDataMutation } from "@aet-dv/dataverse";
import Stack from "@mui/material/Stack";
import ErrorIcon from "@mui/icons-material/Error";
import InfoIcon from "@mui/icons-material/Info";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";

type DatastationTypes = "elsst" | "narcis" | "dansCollectionsSsh" | "gettyAat";

const datastationConfigs: DatastationTypes[] = ["elsst", "narcis", "dansCollectionsSsh", "gettyAat"];

export function KeywordFields({ config }: {
  config: {
    wikidata?: boolean;
    geonames?: boolean;
    elsst?: boolean;
    narcis?: boolean;
    dansCollectionsSsh?: boolean;
    gettyAat?: boolean;
    autoSuggest?: boolean;
  };
}) {
  const { useAppDispatch, useAppSelector } = useStoreHooks<KeywordState>();
  const dispatch = useAppDispatch();
  const keywords = useAppSelector(getFields());
  const [ submitDirectData, { isLoading: submitLoading, isSuccess: submitSuccess, isError: submitError, error: submitErrorMessage } ] = useSubmitDataMutation();
  const { apiToken, doi } = useApiToken();

  const onSave = (field: KeywordSource, data: Keyword[] ) => {
    dispatch(setField({
      field: field,
      value: data as Keyword[],
    }));
  };

  const initialized = useAppSelector(getInitialized);
  const autoSuggestDone = !config.autoSuggest || initialized.autoSuggest;

  // Skip only when BOTH are done, because auto-suggest needs dv.content
  const { data: dv, isLoading: isLoadingDataverseDataset } = useFetchDataverseQuery(
    { doi, apiToken },
    { skip: initialized.dataverse && autoSuggestDone }
  );

  const { data: suggested, isLoading: isLoadingAutoSuggestedKeywords } = useGenerateKeywordsQuery(
    {
      title: dv?.content?.title ?? "",
      subtitle: dv?.content?.subtitle ?? "",
      description: dv?.content?.description ?? "",
    },
    { skip: autoSuggestDone || !dv?.content?.title }
  );

  useEffect(() => {
    if (dv?.keywords && !initialized.dataverse) {
      dispatch(hydrate({ source: "dataverse", data: dv.keywords }));
    }
  }, [dv, initialized.dataverse]);

  useEffect(() => {
    if (suggested && !initialized.autoSuggest) {
      dispatch(hydrate({ source: "autoSuggest", data: suggested }));
    }
  }, [suggested, initialized.autoSuggest]);

  return (
    <BoxWrap>
      <TabHeader
        title="Keywords"
        subtitle={`Add keywords from different sources to your dataset.`}
      />
      <Stack direction={{xs: "column", sm: "row"}} spacing={{ xs: 0, sm: 2, md: 3 }} mb={2} mt={-1}>
        <Stack direction="row" spacing={1} alignItems="center"><InfoIcon color="success" /><Typography variant="body2">Present in Dataverse</Typography></Stack>
        <Stack direction="row" spacing={1} alignItems="center"><ErrorIcon color="warning" /><Typography variant="body2">Incomplete in Dataverse</Typography></Stack>
        {config.autoSuggest && <Stack direction="row" spacing={1} alignItems="center"><AutoAwesomeIcon color="primary" /><Typography variant="body2">Auto-suggested keyword</Typography></Stack>}
      </Stack>
      <Box sx={{position: 'relative'}}>
        {isLoadingDataverseDataset || isLoadingAutoSuggestedKeywords ? (
          <Box sx={{ 
            position: 'absolute', 
            top: 0, 
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(255, 255, 255, 0.8)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 10,
           }}>
            <Typography>
              {isLoadingDataverseDataset && "Loading keywords from Dataverse..."}
              {isLoadingAutoSuggestedKeywords && "Loading auto-suggested keywords..."}
            </Typography>
          </Box>
        ) : null}
        {config.wikidata && (
          <WikidataField 
            onSave={(data) => onSave("wikidata", data)} 
            value={keywords.wikidata} 
          />
        )}
        {config.geonames && (
          <GeonamesField 
            onSave={(data) => onSave("geonames", data)} 
            value={keywords.geonames} 
          />
        )}
        {datastationConfigs.map((item) =>
          config[item] ? (
            <DatastationsField
              key={item}
              onSave={(data) => onSave(item, data)}
              value={keywords[item]}
              type={item}
            />
          ) : null
        )}
      </Box>

      <Submit 
        disabled={!Object.values(keywords).some(arr => arr.length > 0)} 
        isLoading={submitLoading} 
        isError={submitError} 
        isSuccess={submitSuccess} 
        error={submitErrorMessage as FetchBaseQueryError}
        onClick={() => submitDirectData({ data: keywordFormatter(keywords), doi: doi, apiToken: apiToken })}
      />

    </BoxWrap>
  );
};

function WikidataField({ onSave, value }: { 
  onSave: (data: Keyword[]) => void;
  value: Keyword[];
}) {
  const [inputValue, setInputValue] = useState<string>("");
  const debouncedInputValue = useDebounce(inputValue, 500)[0];
  // Fetch data on input change
  const { data, isFetching, isLoading } =
    useFetchWikidataQuery(debouncedInputValue, {
      skip: debouncedInputValue === "",
    });

  return (
    <Box mb={2}>
      <SubHeader 
        title={vocabMap.wikidata.name}
        subtitle={vocabMap.wikidata.description}
      />
      <AutocompleteAPIField
        inputValue={inputValue}
        setInputValue={setInputValue}
        debouncedInputValue={debouncedInputValue}
        data={data}
        isLoading={isLoading}
        isFetching={isFetching}
        multiSelect
        label="Wikidata keywords"
        onSave={onSave}
        value={value}
      />
    </Box>
  );
};

function GeonamesField({ onSave, value }: { 
  onSave: (data: Keyword[]) => void;
  value: Keyword[];
}) {
  const [inputValue, setInputValue] = useState<string>("");
  const debouncedInputValue = useDebounce(inputValue, 500)[0];
  // Fetch data on input change
  const { data, isFetching, isLoading } =
    useFetchGeonamesFreeTextQuery(debouncedInputValue, {
      skip: debouncedInputValue === "",
    });

  return (
    <Box mb={2}>
      <SubHeader 
        title={vocabMap.geonames.name}
        subtitle={vocabMap.geonames.description}
      />
      <AutocompleteAPIField
        inputValue={inputValue}
        setInputValue={setInputValue}
        debouncedInputValue={debouncedInputValue}
        data={data}
        isLoading={isLoading}
        isFetching={isFetching}
        label="Geonames locations"
        onSave={onSave}
        value={value}
      />
    </Box>
  );
};

function DatastationsField({ type, onSave, value }: { 
  type: DatastationTypes;
  onSave: (data: Keyword[]) => void;
  value: Keyword[];
}) {
  const [inputValue, setInputValue] = useState<string>("");
  const debouncedInputValue = useDebounce(inputValue, 500)[0];
  // Fetch data on input change
  const { data, isFetching, isLoading } =
    useFetchDatastationsTermQuery(
      {
        vocabulary: type,
        query: debouncedInputValue,
      },
      { skip: debouncedInputValue === "" },
    );

  return (
    <Box mb={2}>
      <SubHeader 
        title={vocabMap[type].name}
        subtitle={vocabMap[type].description}
      />
      <AutocompleteAPIField
        inputValue={inputValue}
        setInputValue={setInputValue}
        debouncedInputValue={debouncedInputValue}
        data={data}
        isLoading={isLoading}
        isFetching={isFetching}
        multiSelect
        label={vocabMap[type].name}
        onSave={onSave}
        value={value}
      />
    </Box>
  );
};