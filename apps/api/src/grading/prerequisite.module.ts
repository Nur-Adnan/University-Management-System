import { Global, Module } from '@nestjs/common';
import { PREREQUISITE_PORT } from '../enrollment/prerequisite.port';
import { GradingModule } from './grading.module';
import { AcademicHistoryService } from './academic-history.service';

/**
 * Wires enrollment's prerequisite port to grading's academic-history read model. `@Global` so
 * enrollment resolves the port WITHOUT importing grading (which would cycle). Dependency direction
 * stays one-way: prerequisite → grading → enrollment.
 */
@Global()
@Module({
  imports: [GradingModule],
  providers: [{ provide: PREREQUISITE_PORT, useExisting: AcademicHistoryService }],
  exports: [PREREQUISITE_PORT],
})
export class PrerequisiteModule {}
