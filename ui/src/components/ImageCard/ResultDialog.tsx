import GraphModal from './GraphModal/GraphModal';
import InfoModal from './InfoModal/InfoModal';
import ScanDialog from '../ScanDialog';
import styles from './ImageCard.module.css';
import type { ImageType, EverythingObj } from '../../../../types';

interface Props {
  imgObj: ImageType;
  chartOpen: boolean;
  severity: keyof EverythingObj | null;
  showTable: (level?: keyof EverythingObj) => void;
  showGraph: () => void;
  onClose: () => void;
}

export default function ResultDialog({ imgObj, chartOpen, severity, showTable, showGraph, onClose }: Props) {
  return <ScanDialog title={imgObj.ScanName} label={chartOpen ? 'Severity chart' : 'Vulnerability table'}
    closeLabel={chartOpen ? 'Close severity chart' : 'Close vulnerability table'} onClose={onClose}
    action={<button type="button" className={styles.viewButton}
      aria-label={chartOpen ? 'View severity table' : 'Show severity chart'}
      onClick={chartOpen ? () => showTable() : showGraph}>
      {chartOpen ? 'View severity table' : 'View chart'}
    </button>}>
      {chartOpen ? <GraphModal image={imgObj} onDetails={showTable} /> :
        severity && <InfoModal key={severity} image={imgObj} severity={severity} />}
  </ScanDialog>;
}
