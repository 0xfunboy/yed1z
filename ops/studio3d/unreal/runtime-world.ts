export const paint=String.raw`#pragma once
#include "CoreMinimal.h"
#include "Materials/MaterialInterface.h"
#include "ProceduralMeshComponent.h"

struct FHarborPaint
{
    TArray<FVector> Vertices,Normals;
    TArray<FColor> Colors;
    TArray<int32> Indices;
    void Box(FVector Center,FVector Size,FColor Ink)
    {
        const FVector H=Size*.5;
        for (int32 Axis=0;Axis<3;++Axis)
        for (int32 Side : {-1,1})
        {
            FVector N=FVector::ZeroVector,U=N,V=N;
            N[Axis]=Side;
            U[(Axis+1)%3]=Side*H[(Axis+1)%3];
            V[(Axis+2)%3]=H[(Axis+2)%3];
            const FVector C=Center+N*H[Axis];
            const int32 I=Vertices.Num();
            for (const FVector& Point : {C-U-V,C+U-V,C+U+V,C-U+V})
            {
                Vertices.Add(Point); Colors.Add(Ink); Normals.Add(N);
            }
            Indices.Append({I,I+2,I+1,I,I+3,I+2});
        }
    }
    UProceduralMeshComponent* Attach(AActor* Owner,USceneComponent* Parent,UMaterialInterface* Material,FName Socket=NAME_None)
    {
        auto* Mesh=NewObject<UProceduralMeshComponent>(Owner);
        Mesh->SetupAttachment(Parent,Socket);
        Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Mesh->SetCanEverAffectNavigation(false);
        if (Material) Mesh->SetMaterial(0,Material);
        Mesh->CreateMeshSection(0,Vertices,Indices,Normals,TArray<FVector2D>(),Colors,TArray<FProcMeshTangent>(),false);
        Mesh->RegisterComponent();
        return Mesh;
    }
};
`;

export const dockHeader=String.raw`#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Pawn.h"
#include "HarborRules.h"
#include "HarborDock.generated.h"

class UPointLightComponent;
class UBoxComponent;
struct FHarborArt;

UCLASS()
class YED1ZHARBOR_API AHarborGuide : public APawn
{
    GENERATED_BODY()
public:
    AHarborGuide();
    virtual void Tick(float DeltaSeconds) override;
};

UCLASS()
class YED1ZHARBOR_API AHarborDock : public AActor
{
    GENERATED_BODY()
public:
    AHarborDock();
    void Build(const FHarborArt& Art,bool bDetailed);
    void Detail(bool bDetailed);
    void Update(const Harbor::Quest& State,double Time);
    bool IsOpen() const;
private:
    UPROPERTY() TObjectPtr<USceneComponent> Hinge;
    UPROPERTY() TObjectPtr<USceneComponent> Extra;
    UPROPERTY() TObjectPtr<UBoxComponent> Buoy;
    UPROPERTY() TObjectPtr<UPointLightComponent> Beacon;
    UPROPERTY() TObjectPtr<class UDirectionalLightComponent> Sun;
    UBoxComponent* Solid(FVector Center,FVector HalfSize);
    void Display(const FHarborArt& Art);
};
`;
export const dockSource=String.raw`#include "HarborDock.h"
#include "Yed1zHarborMode.h"
#include "HarborPaint.h"
#include "AIController.h"
#include "Components/BoxComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"

namespace
{
const FColor Brass(248,163,44),Cedar(127,55,34),Slate(21,43,59),Salt(245,211,162),Jade(16,144,133);
const FVector Mooring(25,-650,-47);
}

AHarborGuide::AHarborGuide()
{
    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Compass")));
    PrimaryActorTick.bCanEverTick=true;
    AutoPossessAI=EAutoPossessAI::PlacedInWorldOrSpawned;
    AIControllerClass=AAIController::StaticClass();
}
void AHarborGuide::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    auto* Mode=GetWorld()->GetAuthGameMode<AYed1zHarborMode>();
    if (!Mode || !GetController()) return;
    const auto Goal=Mode->State.Target();
    const double Time=GetWorld()->GetTimeSeconds();
    const double Radius=Mode->State.Finished()?265:15;
    const FVector Target(Goal.X+Radius*FMath::Cos(Time),Goal.Y+Radius*FMath::Sin(Time),193+18*FMath::Sin(Time*3));
    SetActorLocation(FMath::VInterpConstantTo(GetActorLocation(),Target,DeltaSeconds,310.f));
    SetActorRotation(FRotator(0,Time*84,0));
}

AHarborDock::AHarborDock()
{
    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Quay")));
}
UBoxComponent* AHarborDock::Solid(FVector Center,FVector HalfSize)
{
    auto* Body=NewObject<UBoxComponent>(this);
    Body->SetupAttachment(GetRootComponent());
    Body->InitBoxExtent(HalfSize);
    Body->SetRelativeLocation(Center);
    Body->SetCollisionProfileName(TEXT("BlockAllDynamic"));
    Body->SetCollisionResponseToChannel(ECC_Camera,ECR_Ignore);
    Body->SetGenerateOverlapEvents(false);
    Body->RegisterComponent();
    return Body;
}
void AHarborDock::Display(const FHarborArt& Art)
{
    FBox Bounds(ForceInit);
    for (UStaticMesh* Part:Art.Prop) Bounds+=Part->GetBoundingBox();
    if (!Bounds.IsValid || Bounds.GetSize().GetMax()<.001)
    {
        FHarborPaint Spare;
        Spare.Box({50,300,120},{32,32,64},Jade);
        Spare.Attach(this,GetRootComponent(),Art.Paint.Get());
        return;
    }
    const double Scale=64.0/Bounds.GetSize().GetMax();
    const FVector Mid=Bounds.GetCenter();
    const FVector Offset=FVector(50,300,88)-Scale*FVector(Mid.X,Mid.Y,Bounds.Min.Z);
    for (UStaticMesh* Part:Art.Prop)
    {
        auto* DisplayPart=NewObject<UStaticMeshComponent>(this);
        DisplayPart->SetupAttachment(GetRootComponent());
        DisplayPart->SetStaticMesh(Part);
        DisplayPart->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        DisplayPart->SetRelativeScale3D(FVector(Scale));
        DisplayPart->SetRelativeLocation(Offset);
        DisplayPart->RegisterComponent();
    }
}

void AHarborDock::Build(const FHarborArt& Art,bool bDetailed)
{
    Solid({0,0,-16},{550,490,16});
    for (const auto& B:Harbor::Blocks)
    {
        const double H=(&B==&Harbor::Blocks[0])?37:80;
        Solid({B.Center.X,B.Center.Y,H},{B.HalfX,B.HalfY,H});
    }
    FHarborPaint Deck,Lid,Fine,Float;
    Deck.Box({0,0,-108},{25000,25000,56},FColor(9,83,106));
    Deck.Box({0,0,-36},{1100,980,60},Slate);
    for (int32 I=0; I<28; ++I)
    {
        const double X=(I-13.5)*39;
        Deck.Box({X,0,-5},{38,977,10},FColor(152+I*23%42,90+I*31%29,59+I*19%24));
        for (double Y:{-440.,-208.,208.,440.}) Fine.Box({X,Y,.5},{3,3,1},Slate);
    }
    for (int32 Sign : {-1,1})
    {
        Deck.Box(FVector(0,Sign*485,11),{1100,16,22},Jade);
        Deck.Box(FVector(Sign*544,0,11),{16,980,22},Jade);
        for (int32 I=-3; I<=3; ++I)
        {
            Deck.Box(FVector(I*160,Sign*487,0),{28,28,192},Cedar);
            Deck.Box(FVector(I*160,Sign*487,89),{31,31,16},Brass);
        }
        for (int32 I=0; I<6; ++I)
        {
            const double X=950+I*112;
            Fine.Box(FVector(X,Sign*780,70),{107,260,300+I*32.},I%2?Jade:Salt);
            Fine.Box(FVector(X,Sign*642,100),{72,18,142},Slate);
        }
    }
    for (int32 I=0;I<5;++I)
        Deck.Box(FVector(1460,80,5+I*125),FVector(290-I*28,290-I*28,125),I%2?Cedar:Salt);
    Deck.Box({1460,80,600},{206,206,35},Slate);
    Deck.Box({1460,80,658},{122,122,82},Brass);
    Deck.Box({1460,80,712},{159,159,28},Slate);
    for (int32 I=0;I<110;++I)
        Fine.Box(FVector((I*367)%3500-1750,(I*514)%2900-1450,-80),FVector(30+I%13*10,8,2),Jade);
    Deck.Box({262,-243,60},{104,128,120},Cedar);
    for (double Z:{7.,113.}) Deck.Box({262,-243,Z},{110,132,14},Salt);
    Deck.Box({50,300,44},{64,64,88},Slate);
    for (double Z:{6.,82.}) Deck.Box({50,300,Z},{66,66,9},Brass);
    Deck.Box({0,0,32},{74,124,60},Cedar);
    Deck.Box({0,0,61},{66,116,3},Slate);
    Lid.Box({-37,0,10},{74,124,20},Jade);
    for (double Y:{-48.,48.})
    {
        Deck.Box({0,Y,32},{77,12,60},Brass);
        Lid.Box({-37,Y,10},{77,12,23},Brass);
    }
    Lid.Box({-76,0,2},{6,20,20},Brass);
    Deck.Attach(this,GetRootComponent(),Art.Paint.Get());
    Hinge=Lid.Attach(this,GetRootComponent(),Art.Paint.Get());
    Hinge->SetRelativeLocation(FVector(37,0,62));
    Extra=Fine.Attach(this,GetRootComponent(),Art.Paint.Get());
    Display(Art);
    Buoy=Solid(Mooring,{27,27,43});
    Buoy->SetEnableGravity(false);
    Buoy->SetLinearDamping(3);
    Buoy->SetSimulatePhysics(true);
    Float.Box({0,0,0},{54,54,86},Cedar);
    Float.Box({0,0,19},{56,56,19},Salt);
    Float.Attach(this,Buoy.Get(),Art.Paint.Get());
    GetWorld()->SpawnActor<ASkyAtmosphere>();
    Sun=NewObject<UDirectionalLightComponent>(this);
    Sun->SetMobility(EComponentMobility::Movable);
    Sun->SetRelativeRotation(FRotator(-50,42,0));
    Sun->SetLightColor(FLinearColor(1.f,.82f,.62f));
    Sun->SetIntensity(4);
    Sun->RegisterComponent();
    auto* Sky=NewObject<USkyLightComponent>(this);
    Sky->SetMobility(EComponentMobility::Movable);
    Sky->SetIntensity(.75f);
    Sky->RegisterComponent();
    Beacon=NewObject<UPointLightComponent>(this);
    Beacon->SetMobility(EComponentMobility::Movable);
    Beacon->SetRelativeLocation(FVector(50,300,186));
    Beacon->SetAttenuationRadius(345);
    Beacon->SetCastShadows(false);
    Beacon->SetLightColor(FLinearColor(.15f,.88f,.72f));
    Beacon->RegisterComponent();
    if (auto* Bot=GetWorld()->SpawnActor<AHarborGuide>(FVector(-275,0,210),FRotator::ZeroRotator))
    {
        FHarborPaint Arrow;
        for (int32 I=0; I<4; ++I) Arrow.Box(FVector(0,0,I*6),FVector(7+I*7,7+I*7,6),I==2?Slate:Brass);
        Arrow.Attach(Bot,Bot->GetRootComponent(),Art.Paint.Get());
    }
    Detail(bDetailed);
}
void AHarborDock::Detail(bool bDetailed)
{
    Extra->SetVisibility(bDetailed);
    Sun->SetCastShadows(bDetailed);
    Beacon->SetVisibility(bDetailed);
}
void AHarborDock::Update(const Harbor::Quest& State,double Time)
{
    Hinge->SetRelativeRotation(FRotator(State.Pitch(),0,0));
    const FVector Target=Mooring+FVector(12*FMath::Cos(Time),0,17*FMath::Sin(Time*2));
    Buoy->AddForce((Target-Buoy->GetComponentLocation())*10,NAME_None,true);
    Beacon->SetIntensity(State.Finished()?3900.f:State.HasPack()?float(2100+780*FMath::Sin(Time*4)):0.f);
}
bool AHarborDock::IsOpen() const
{
    return Hinge && Hinge->GetRelativeRotation().Vector().Z<-.95;
}
`;
