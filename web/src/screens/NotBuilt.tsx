import { Title } from '../ui/Title.js'

export const NotBuilt = ({ name }: { name: string }) => (
  <>
    <Title>{name}</Title>
    <p className="lead">This screen is not built yet.</p>
  </>
)
