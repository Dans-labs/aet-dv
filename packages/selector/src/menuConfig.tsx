import { type ReactElement, lazy, Suspense } from 'react';
import TerminalIcon from '@mui/icons-material/Terminal';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import KeyIcon from '@mui/icons-material/Key';
import SellIcon from '@mui/icons-material/Sell';
import PublicIcon from '@mui/icons-material/Public';
import { CircularProgress } from '@mui/material';

// Lazy load the heavy components
const SoftwareHeritageForm = lazy(() => 
  import('@aet-dv/swh-registration').then(m => ({ default: m.SoftwareHeritageForm }))
);
const Keywords = lazy(() => 
  import('@aet-dv/keywords').then(m => ({ default: m.Keywords }))
);
const FileUpload = lazy(() => 
  import('@aet-dv/file-upload').then(m => ({ default: m.FileUpload }))
);
const GeoData = lazy(() => 
  import('@aet-dv/geomap').then(m => ({ default: m.GeoData }))
);
const DataAccessProtocolForm = lazy(() => 
  import('@aet-dv/data-access-protocol').then(m => ({ default: m.DataAccessProtocolForm }))
);

export type MenuKey = 'swh' | 'fileUpload' | 'keywords' | 'geo' | 'dap';
export type KeywordsMenuKey = 'wikidata' | 'geonames' | 'elsst' | 'narcis' | 'dansCollectionsSsh' | 'gettyAat' | 'autoSuggest';

export type MenuItemConfig = {
  key: MenuKey;
  label: string;
  isEnabled: boolean;
  renderDrawerContent: () => ReactElement | null;
  icon: ReactElement;
};

export type MenuConfig = {
  swh?: boolean;
  fileUpload?: boolean;
  keywords?: {
    [K in KeywordsMenuKey]?: boolean;
  };
  geo?: {
    geonames?: boolean;
    map?: {
      draw?: {
        point?: boolean;
        line?: boolean;
        polygon?: boolean;
        rectangle?: boolean;
      };
    };
  };
  dap?: boolean;
};

// Loading fallback component
export const LoadingFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}>
    <CircularProgress />
  </div>
);

export const getMenuItems = (config: MenuConfig): MenuItemConfig[] => [
  {
    key: 'swh',
    label: 'Register with Software Heritage',
    isEnabled: !!config.swh,
    renderDrawerContent: () => (
      <Suspense fallback={<LoadingFallback />}>
        <SoftwareHeritageForm />
      </Suspense>
    ),
    icon: <TerminalIcon />,
  },
  {
    key: 'fileUpload',
    label: 'Large file uploads and processing',
    isEnabled: !!config.fileUpload,
    renderDrawerContent: () => (
      <Suspense fallback={<LoadingFallback />}>
        <FileUpload />
      </Suspense>
    ),
    icon: <CloudUploadIcon />,
  },
  {
    key: 'keywords',
    label: 'Easy keyword management',
    isEnabled: !!config.keywords,
    renderDrawerContent: () => config.keywords ? (
      <Suspense fallback={<LoadingFallback />}>
        <Keywords config={config.keywords} />
      </Suspense>
    ) : null,
    icon: <SellIcon />,
  },
  {
    key: 'geo',
    label: 'Geospatial data',
    isEnabled: !!config.geo,
    renderDrawerContent: () => config.geo ? (
      <Suspense fallback={<LoadingFallback />}>
        <GeoData config={config.geo} />
      </Suspense>
    ) : null,
    icon: <PublicIcon />,
  },
  {
    key: 'dap',
    label: 'Data Access Protocol',
    isEnabled: !!config.dap,
    renderDrawerContent: () => config.dap ? (
      <Suspense fallback={<LoadingFallback />}>
        <DataAccessProtocolForm />
      </Suspense>
    ) : null,
    icon: <KeyIcon />,
  },
];