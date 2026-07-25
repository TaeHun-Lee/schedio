-- Apply only after taking a D1 export and stopping writers.
ALTER TABLE result_artifacts DROP COLUMN normalization_status;
