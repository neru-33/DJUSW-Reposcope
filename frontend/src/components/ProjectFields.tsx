import { Divider, Radio, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { DateInput } from '@mantine/dates'
import type { Visibility } from '../api/projects'
import { PUBLIC_NOTICE, type ProjectField, type ProjectFieldErrors, type ProjectFormValues } from './projectForm'

const visibilityOptions: { value: Visibility; label: string; description: string }[] = [
  { value: 'TEAM', label: '팀원에게만', description: '팀원, 교수, 운영자만 볼 수 있습니다.' },
  {
    value: 'STUDENTS',
    label: '학생 모두',
    description: '로그인한 학생 누구나 둘러보기에서 찾아 개요와 활동을 볼 수 있습니다.',
  },
]

export function VisibilityField({
  value,
  onChange,
  disabled,
}: {
  value: Visibility
  onChange: (value: Visibility) => void
  disabled?: boolean
}) {
  return (
    <Stack gap="sm">
      <Radio.Group value={value} onChange={(v) => onChange(v as Visibility)} aria-label="공개 범위">
        <Stack gap="sm">
          {visibilityOptions.map((option) => (
            <label
              key={option.value}
              className="choice"
              data-checked={value === option.value}
              data-disabled={disabled || undefined}
            >
              <Radio value={option.value} mt={2} disabled={disabled} aria-label={option.label} />
              <div>
                <Text fw={600}>{option.label}</Text>
                <Text size="sm" c="dimmed" mt={2}>
                  {option.description}
                </Text>
              </div>
            </label>
          ))}
        </Stack>
      </Radio.Group>
      {value === 'STUDENTS' && (
        <div className="public-notice" role="note" aria-label="공개 안내">
          <ul>
            {PUBLIC_NOTICE.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </Stack>
  )
}

/** V-4 등록과 V-12 설정이 함께 쓰는 입력란. 기준: docs/screen-flow.md 5장, docs/ui-guide.md 6장 입력 */
export function ProjectFields({
  values,
  errors,
  onChange,
  disabled,
}: {
  values: ProjectFormValues
  errors: ProjectFieldErrors
  onChange: <K extends ProjectField>(field: K, value: ProjectFormValues[K]) => void
  disabled?: boolean
}) {
  return (
    <Stack gap="lg">
      <Title order={2}>기본 정보</Title>
      <TextInput
        label="프로젝트 이름"
        required
        maxLength={100}
        value={values.name}
        onChange={(event) => onChange('name', event.currentTarget.value)}
        error={errors.name}
        disabled={disabled}
      />
      <TextInput
        label="팀 이름"
        placeholder="선택"
        maxLength={50}
        value={values.team_name}
        onChange={(event) => onChange('team_name', event.currentTarget.value)}
        error={errors.team_name}
        disabled={disabled}
      />
      <Textarea
        label="설명"
        description="목록 카드의 소개로 두 줄까지 보입니다."
        placeholder="선택"
        autosize
        minRows={3}
        maxLength={500}
        value={values.description}
        onChange={(event) => onChange('description', event.currentTarget.value)}
        error={errors.description}
        disabled={disabled}
      />

      <Divider color="var(--mantine-color-default-border)" />

      <Title order={2}>기간</Title>
      <SimpleGrid cols={{ base: 1, xs: 2 }}>
        <DateInput
          label="시작일"
          placeholder="선택"
          valueFormat="YYYY-MM-DD"
          clearable
          value={values.starts_on}
          onChange={(value) => onChange('starts_on', value)}
          error={errors.starts_on}
          disabled={disabled}
        />
        <DateInput
          label="종료일"
          placeholder="선택"
          valueFormat="YYYY-MM-DD"
          clearable
          minDate={values.starts_on ?? undefined}
          value={values.ends_on}
          onChange={(value) => onChange('ends_on', value)}
          error={errors.ends_on}
          disabled={disabled}
        />
      </SimpleGrid>

      <Divider color="var(--mantine-color-default-border)" />

      <div>
        <Title order={2}>공개 범위</Title>
        <Text size="sm" c="dimmed" mt={4}>
          팀장과 운영자가 설정에서 언제든 바꿀 수 있습니다.
        </Text>
      </div>
      <VisibilityField value={values.visibility} onChange={(v) => onChange('visibility', v)} disabled={disabled} />
    </Stack>
  )
}
