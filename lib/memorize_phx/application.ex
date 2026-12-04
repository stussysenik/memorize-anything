defmodule MemorizePhx.Application do
  # See https://hexdocs.pm/elixir/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    children = [
      MemorizePhxWeb.Telemetry,
      {DNSCluster, query: Application.get_env(:memorize_phx, :dns_cluster_query) || :ignore},
      {Phoenix.PubSub, name: MemorizePhx.PubSub},
      # Start a worker by calling: MemorizePhx.Worker.start_link(arg)
      # {MemorizePhx.Worker, arg},
      # Start to serve requests, typically the last entry
      MemorizePhxWeb.Endpoint
    ]

    # See https://hexdocs.pm/elixir/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: MemorizePhx.Supervisor]
    Supervisor.start_link(children, opts)
  end

  # Tell Phoenix to update the endpoint configuration
  # whenever the application is updated.
  @impl true
  def config_change(changed, _new, removed) do
    MemorizePhxWeb.Endpoint.config_change(changed, removed)
    :ok
  end
end
